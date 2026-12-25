const { toEntity, toEntities } = require('../models/rowMapper');
const { Params, allOf } = require('./sql');

const HEADER = `SELECT t.id, t.semester_id, t.department_id, t.status, t.published_at, d.code AS department_code,
  d.name AS department_name, sem.term, y.name AS academic_year, sem.status AS semester_status,
  sem.start_date AS semester_start, sem.end_date AS semester_end, sem.working_weekdays,
  (SELECT count(*) FROM timetable_slots x WHERE x.timetable_id = t.id) AS slot_count
  FROM timetable t JOIN departments d ON d.id = t.department_id JOIN semesters sem ON sem.id = t.semester_id
  JOIN academic_years y ON y.id = sem.academic_year_id`;

const SLOT = `SELECT s.id, s.timetable_id, s.offering_id, s.class_type_id, s.classroom_id, s.faculty_id, s.weekday,
  to_char(s.start_time, 'HH24:MI') AS start_time, to_char(s.end_time, 'HH24:MI') AS end_time, s.effective_from, s.effective_to,
  c.code AS course_code, c.name AS course_name, o.section, ct.name AS class_type, r.code AS classroom,
  COALESCE((SELECT ARRAY[u.full_name::text] FROM faculty f JOIN users u ON u.id = f.user_id WHERE f.id = s.faculty_id),
    ARRAY(SELECT u.full_name::text FROM faculty_assignments fa JOIN faculty f ON f.id = fa.faculty_id JOIN users u ON u.id = f.user_id
          WHERE fa.offering_id = o.id AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE))) AS faculty_names
  FROM timetable_slots s JOIN timetable t ON t.id = s.timetable_id JOIN course_offerings o ON o.id = s.offering_id
  JOIN courses c ON c.id = o.course_id JOIN class_types ct ON ct.id = s.class_type_id LEFT JOIN classrooms r ON r.id = s.classroom_id`;
const SLOT_ORDER = 'ORDER BY s.weekday, s.start_time, c.code, s.id';

// Slots with the dates they really run on, for overlap checks.
const RUNNING = `SELECT s.id, s.timetable_id, s.offering_id, s.classroom_id, s.faculty_id, s.weekday, s.start_time, s.end_time,
  t.status AS timetable_status, daterange(s.effective_from, COALESCE(s.effective_to, sem.end_date + 1), '[)') AS days
  FROM timetable_slots s JOIN timetable t ON t.id = s.timetable_id JOIN semesters sem ON sem.id = t.semester_id`;
const OVERLAP = 'a.weekday = b.weekday AND a.start_time < b.end_time AND b.start_time < a.end_time AND a.days && b.days';

async function list(db, instituteId, scope, { semesterId, departmentId }) {
  const p = new Params();
  const where = allOf([
    `d.institute_id = ${p.add(instituteId)}`,
    scope.all ? null : `t.department_id = ANY(${p.add(scope.departmentIds)}::bigint[])`,
    semesterId === undefined ? null : `t.semester_id = ${p.add(semesterId)}`,
    departmentId === undefined ? null : `t.department_id = ${p.add(departmentId)}`,
  ]);
  return toEntities((await db.query(`${HEADER} WHERE ${where} ORDER BY sem.start_date DESC, d.code`, p.values)).rows);
}

const findById = async (db, instituteId, id) => toEntity((await db.query(
  `${HEADER} WHERE d.institute_id = $1 AND t.id = $2`, [instituteId, id])).rows[0]);

/** One change at a time per semester, so two edits cannot each miss the other's conflict. */
const lockSemester = (db, semesterId) => db.query(`SELECT pg_advisory_xact_lock(hashtext('timetable'), $1::int)`, [semesterId]);

async function create(db, { semesterId, departmentId }) {
  const { rows } = await db.query(
    'INSERT INTO timetable (semester_id, department_id) VALUES ($1, $2) RETURNING id', [semesterId, departmentId]);
  return rows[0].id;
}

const publish = (db, id, userId) => db.query(
  `UPDATE timetable SET status = 'PUBLISHED', published_at = now(), published_by = $2 WHERE id = $1`, [id, userId]);

const listSlots = async (db, timetableId) => toEntities((await db.query(
  `${SLOT} WHERE s.timetable_id = $1 ${SLOT_ORDER}`, [timetableId])).rows);

const findSlot = async (db, timetableId, id) => toEntity((await db.query(
  `${SLOT} WHERE s.timetable_id = $1 AND s.id = $2`, [timetableId, id])).rows[0]);

async function createSlot(db, v) {
  const { rows } = await db.query(
    `INSERT INTO timetable_slots (timetable_id, offering_id, class_type_id, classroom_id, faculty_id, weekday,
       start_time, end_time, effective_from, effective_to)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [v.timetableId, v.offeringId, v.classTypeId, v.classroomId ?? null, v.facultyId ?? null, v.weekday,
      v.startTime, v.endTime, v.effectiveFrom, v.effectiveTo ?? null]);
  return rows[0].id;
}

const updateSlot = (db, id, v) => db.query(
  `UPDATE timetable_slots SET offering_id = $2, class_type_id = $3, classroom_id = $4, faculty_id = $5, weekday = $6,
     start_time = $7, end_time = $8 WHERE id = $1`,
  [id, v.offeringId, v.classTypeId, v.classroomId ?? null, v.facultyId ?? null, v.weekday, v.startTime, v.endTime]);

const endSlot = (db, id, date) => db.query('UPDATE timetable_slots SET effective_to = $2 WHERE id = $1', [id, date]);
const removeSlot = (db, id) => db.query('DELETE FROM timetable_slots WHERE id = $1', [id]);

/**
 * Overlapping pairs that involve this timetable: within it, or against published timetables of
 * the same semester. A slot without a named faculty member involves everyone assigned to it.
 */
async function findConflicts(db, timetableId, semesterId) {
  const { rows } = await db.query(
    `WITH running AS MATERIALIZED (${RUNNING} WHERE t.semester_id = $2),
     teachers AS (
       SELECT x.id AS slot_id, f.id AS faculty_id, u.full_name::text AS name FROM running x
       JOIN faculty f ON f.id = x.faculty_id OR (x.faculty_id IS NULL AND EXISTS (
         SELECT 1 FROM faculty_assignments fa WHERE fa.offering_id = x.offering_id AND fa.faculty_id = f.id
           AND daterange(fa.start_date, fa.end_date, '[)') && x.days))
       JOIN users u ON u.id = f.user_id)
     SELECT a.id AS slot_id, b.id AS other_slot_id, a.offering_id = b.offering_id AS same_offering,
       CASE WHEN a.classroom_id = b.classroom_id THEN room.code END AS room,
       ARRAY(SELECT ta.name FROM teachers ta JOIN teachers tb ON tb.faculty_id = ta.faculty_id
             WHERE ta.slot_id = a.id AND tb.slot_id = b.id) AS faculty,
       (SELECT count(*) FROM course_registrations ra JOIN course_registrations rb ON rb.student_id = ra.student_id
        WHERE a.offering_id <> b.offering_id AND ra.offering_id = a.offering_id AND rb.offering_id = b.offering_id
          AND ra.status IN ('PENDING','ACTIVE') AND rb.status IN ('PENDING','ACTIVE')) AS students,
       a.weekday, to_char(greatest(a.start_time, b.start_time), 'HH24:MI') AS start_time,
       to_char(least(a.end_time, b.end_time), 'HH24:MI') AS end_time, ca.code AS course_code, cb.code AS other_course_code
     FROM running a JOIN running b ON a.id <> b.id AND ${OVERLAP}
       AND (b.timetable_id = a.timetable_id OR b.timetable_status = 'PUBLISHED')
       AND (b.timetable_id <> a.timetable_id OR a.id < b.id)
     JOIN course_offerings oa ON oa.id = a.offering_id JOIN courses ca ON ca.id = oa.course_id
     JOIN course_offerings ob ON ob.id = b.offering_id JOIN courses cb ON cb.id = ob.course_id
     LEFT JOIN classrooms room ON room.id = a.classroom_id
     WHERE a.timetable_id = $1 ORDER BY a.weekday, 9, a.id, b.id`, [timetableId, semesterId]);
  return toEntities(rows);
}

/** Students whose published classes overlap this offering's: Map of student id to course codes. */
async function studentClashes(db, offeringId, studentIds) {
  const { rows } = await db.query(
    `WITH mine AS MATERIALIZED (${RUNNING} WHERE s.offering_id = $1 AND t.status = 'PUBLISHED'),
     held AS MATERIALIZED (${RUNNING} WHERE t.status = 'PUBLISHED' AND s.offering_id <> $1
       AND t.semester_id = (SELECT semester_id FROM course_offerings WHERE id = $1))
     SELECT r.student_id, array_agg(DISTINCT c.code::text) AS courses
     FROM mine a JOIN held b ON ${OVERLAP}
     JOIN course_registrations r ON r.offering_id = b.offering_id AND r.status IN ('PENDING','ACTIVE')
     JOIN course_offerings o ON o.id = b.offering_id JOIN courses c ON c.id = o.course_id
     WHERE r.student_id = ANY($2::bigint[]) GROUP BY r.student_id`, [offeringId, studentIds]);
  return new Map(rows.map((r) => [r.student_id, r.courses]));
}

const PUBLISHED_NOW = `t.status = 'PUBLISHED' AND t.semester_id = $2 AND (s.effective_to IS NULL OR s.effective_to > $3)
  AND (s.effective_to IS NULL OR s.effective_to > s.effective_from)`;

const listForStudent = async (db, studentId, semesterId, today) => toEntities((await db.query(
  `${SLOT} WHERE ${PUBLISHED_NOW} AND EXISTS (SELECT 1 FROM course_registrations g
     WHERE g.offering_id = o.id AND g.student_id = $1 AND g.status = 'ACTIVE') ${SLOT_ORDER}`,
  [studentId, semesterId, today])).rows);

const listForFaculty = async (db, facultyId, semesterId, today) => toEntities((await db.query(
  `${SLOT} WHERE ${PUBLISHED_NOW} AND (s.faculty_id = $1 OR (s.faculty_id IS NULL AND EXISTS (
     SELECT 1 FROM faculty_assignments fa WHERE fa.offering_id = o.id AND fa.faculty_id = $1
       AND (fa.end_date IS NULL OR fa.end_date > $3)))) ${SLOT_ORDER}`, [facultyId, semesterId, today])).rows);

module.exports = {
  list, findById, lockSemester, create, publish, listSlots, findSlot, createSlot, updateSlot, endSlot,
  removeSlot, findConflicts, studentClashes, listForStudent, listForFaculty,
};
