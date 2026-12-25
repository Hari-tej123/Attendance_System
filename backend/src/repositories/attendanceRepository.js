const { toEntity, toEntities } = require('../models/rowMapper');
const { Params, searchCondition, allOf, pagedQuery, offeringScope } = require('./sql');

const SELECT = `s.id, s.offering_id, s.slot_id, s.class_type_id, s.class_date, to_char(s.start_time, 'HH24:MI') AS start_time,
  to_char(s.end_time, 'HH24:MI') AS end_time, s.topic, s.status, s.submitted_at, s.auto_lock_at, s.locked_at,
  s.cancelled_at, s.cancel_reason, (s.locked_at IS NOT NULL OR COALESCE(s.auto_lock_at <= now(), false)) AS is_locked,
  c.code AS course_code, c.name AS course_name, o.section, ct.name AS class_type,
  sem.term, y.name AS academic_year, sem.status AS semester_status,
  su.full_name AS submitted_by_name, cu.full_name AS cancelled_by_name,
  (SELECT count(*) FROM attendance_records r WHERE r.session_id = s.id) AS record_count,
  (SELECT count(*) FROM attendance_records r JOIN attendance_policy_statuses ps ON ps.policy_id = o.policy_id AND ps.status = r.status
   WHERE r.session_id = s.id AND ps.treatment = 'ATTENDED') AS attended_count`;
const FROM = `attendance_sessions s JOIN course_offerings o ON o.id = s.offering_id JOIN courses c ON c.id = o.course_id
  JOIN class_types ct ON ct.id = s.class_type_id JOIN semesters sem ON sem.id = o.semester_id
  JOIN academic_years y ON y.id = sem.academic_year_id
  LEFT JOIN users su ON su.id = s.submitted_by LEFT JOIN users cu ON cu.id = s.cancelled_by`;

async function list(db, instituteId, scope, { q, offeringId, semesterId, status, from, to, page, pageSize }) {
  const p = new Params();
  const when = (condition, value) => (value === undefined ? null : `${condition} ${p.add(value)}`);
  const where = allOf([
    `y.institute_id = ${p.add(instituteId)}`, offeringScope(p, scope),
    when('s.offering_id =', offeringId), when('o.semester_id =', semesterId), when('s.status =', status),
    when('s.class_date >=', from), when('s.class_date <=', to), searchCondition(p, ['c.code', 'c.name', 's.topic'], q),
  ]);
  return pagedQuery(db, {
    select: SELECT, from: FROM, where, orderBy: 's.class_date DESC, s.start_time DESC, s.id DESC', params: p, page, pageSize,
  });
}

/** With a scope, returns null for a session the user may not see. */
async function findById(db, instituteId, id, scope = { all: true }) {
  const p = new Params();
  const where = allOf([`y.institute_id = ${p.add(instituteId)}`, `s.id = ${p.add(id)}`, offeringScope(p, scope)]);
  return toEntity((await db.query(`SELECT ${SELECT} FROM ${FROM} WHERE ${where}`, p.values)).rows[0]);
}

const lock = (db, id) => db.query('SELECT 1 FROM attendance_sessions WHERE id = $1 FOR UPDATE', [id]);

async function findOverlap(db, { offeringId, classDate, startTime, endTime }) {
  const { rows } = await db.query(
    `SELECT id FROM attendance_sessions WHERE offering_id = $1 AND class_date = $2 AND status <> 'CANCELLED'
       AND start_time < $4 AND end_time > $3`, [offeringId, classDate, startTime, endTime]);
  return rows[0]?.id ?? null;
}

async function create(db, v) {
  const { rows } = await db.query(
    `INSERT INTO attendance_sessions (offering_id, slot_id, class_type_id, class_date, start_time, end_time, topic, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [v.offeringId, v.slotId ?? null, v.classTypeId, v.classDate, v.startTime, v.endTime, v.topic ?? null, v.createdBy]);
  return rows[0].id;
}

/** The roster: students whose registration covered the class date, whatever their status is now. */
const listRoster = async (db, offeringId, classDate) => toEntities((await db.query(
  `SELECT r.id AS registration_id, r.student_id FROM course_registrations r
   WHERE r.offering_id = $1 AND r.status IN ('ACTIVE','WITHDRAWN') AND r.effective_from <= $2
     AND (r.effective_to IS NULL OR r.effective_to > $2)`, [offeringId, classDate])).rows);

/**
 * Everyone on the roster, with their record if there is one, plus anyone who has a record but was
 * later taken off the roster by a backdated withdrawal.
 */
const listStudents = async (db, session) => toEntities((await db.query(
  `WITH roster AS (
     SELECT r.student_id FROM course_registrations r
     WHERE r.offering_id = $2 AND r.status IN ('ACTIVE','WITHDRAWN') AND r.effective_from <= $3
       AND (r.effective_to IS NULL OR r.effective_to > $3))
   SELECT st.id AS student_id, st.roll_number, u.full_name, d.code AS department_code, st.section,
     a.id AS record_id, a.status, ros.student_id IS NOT NULL AS on_roster
   FROM roster ros FULL JOIN (SELECT * FROM attendance_records WHERE session_id = $1) a ON a.student_id = ros.student_id
   JOIN students st ON st.id = COALESCE(ros.student_id, a.student_id) JOIN users u ON u.id = st.user_id
   JOIN batches b ON b.id = st.batch_id JOIN programmes p ON p.id = b.programme_id JOIN departments d ON d.id = p.department_id
   ORDER BY st.roll_number`, [session.id, session.offeringId, session.classDate])).rows);

/** One statement, so every record is written or none. rows: [{ studentId, registrationId, status }] */
const createRecords = (db, { sessionId, offeringId, markedBy }, rows) => db.query(
  `INSERT INTO attendance_records (session_id, offering_id, student_id, registration_id, status, marked_by)
   SELECT $1, $2, i."studentId", i."registrationId", i.status, $3
   FROM jsonb_to_recordset($4::jsonb) AS i ("studentId" bigint, "registrationId" bigint, status text)
   RETURNING id`, [sessionId, offeringId, markedBy, JSON.stringify(rows)]);

const markSubmitted = (db, id, { userId, lockAfterHours, topic }) => db.query(
  `UPDATE attendance_sessions SET status = 'SUBMITTED', submitted_by = $2, submitted_at = now(),
     auto_lock_at = now() + make_interval(hours => $3::int), topic = COALESCE($4, topic) WHERE id = $1`,
  [id, userId, lockAfterHours, topic ?? null]);

const cancel = (db, id, { userId, reason }) => db.query(
  `UPDATE attendance_sessions SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now(), cancel_reason = $3 WHERE id = $1`,
  [id, userId, reason]);

const setLocked = (db, id, userId) => db.query(
  'UPDATE attendance_sessions SET locked_at = now(), locked_by = $2 WHERE id = $1', [id, userId]);

/** The automatic lock starts counting again. */
const unlock = (db, id, lockAfterHours) => db.query(
  `UPDATE attendance_sessions SET locked_at = NULL, locked_by = NULL,
     auto_lock_at = now() + make_interval(hours => $2::int) WHERE id = $1`, [id, lockAfterHours]);

const findRecord = async (db, instituteId, id) => toEntity((await db.query(
  `SELECT a.id, a.session_id, a.student_id, a.status FROM attendance_records a
   JOIN students st ON st.id = a.student_id WHERE st.institute_id = $1 AND a.id = $2`, [instituteId, id])).rows[0]);

const findRecordOf = async (db, sessionId, studentId) => toEntity((await db.query(
  'SELECT id, session_id, student_id, status FROM attendance_records WHERE session_id = $1 AND student_id = $2', [sessionId, studentId])).rows[0]);

const updateRecord = (db, id, { status, markedBy }) => db.query(
  'UPDATE attendance_records SET status = $2, marked_by = $3 WHERE id = $1', [id, status, markedBy]);

/** Published slots a faculty member teaches on a date that runs as the given weekday. */
const listSlotsFor = async (db, facultyId, semesterId, date, weekday) => toEntities((await db.query(
  `SELECT s.id AS slot_id, s.offering_id, to_char(s.start_time, 'HH24:MI') AS start_time, to_char(s.end_time, 'HH24:MI') AS end_time,
     c.code AS course_code, c.name AS course_name, o.section, ct.name AS class_type, room.code AS classroom,
     o.finalized_at IS NOT NULL AS is_finalized
   FROM timetable_slots s JOIN timetable t ON t.id = s.timetable_id JOIN course_offerings o ON o.id = s.offering_id
   JOIN courses c ON c.id = o.course_id JOIN class_types ct ON ct.id = s.class_type_id LEFT JOIN classrooms room ON room.id = s.classroom_id
   JOIN faculty_assignments fa ON fa.offering_id = o.id AND fa.faculty_id = $1
     AND fa.start_date <= CURRENT_DATE AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE)
   WHERE t.semester_id = $2 AND t.status = 'PUBLISHED' AND o.status = 'ACTIVE' AND s.weekday = $4
     AND s.effective_from <= $3 AND (s.effective_to IS NULL OR s.effective_to > $3)
     AND (s.faculty_id IS NULL OR s.faculty_id = $1)
   ORDER BY s.start_time, c.code`, [facultyId, semesterId, date, weekday])).rows);

/** The slot, if it belongs to the offering and runs on the date. */
const findSlot = async (db, slotId, offeringId, date) => toEntity((await db.query(
  `SELECT s.id, s.class_type_id, s.weekday, to_char(s.start_time, 'HH24:MI') AS start_time, to_char(s.end_time, 'HH24:MI') AS end_time
   FROM timetable_slots s JOIN timetable t ON t.id = s.timetable_id
   WHERE s.id = $1 AND s.offering_id = $2 AND t.status = 'PUBLISHED' AND s.effective_from <= $3
     AND (s.effective_to IS NULL OR s.effective_to > $3)`, [slotId, offeringId, date])).rows[0]);

/**
 * A student's counted classes per offering. Only submitted sessions count, and the policy says
 * how each status counts. not_recorded: classes held while registered, but without a record.
 */
async function countsForStudent(db, studentId, scope) {
  const p = new Params();
  p.add(studentId);
  const visible = allOf([offeringScope(p, scope)]);
  return toEntities((await db.query(
  `WITH mine AS (
     SELECT offering_id, bool_or(status = 'ACTIVE') AS is_registered FROM course_registrations
     WHERE student_id = $1 AND status IN ('ACTIVE','WITHDRAWN') GROUP BY offering_id),
   counted AS (
     SELECT a.offering_id, count(*) FILTER (WHERE ps.treatment = 'ATTENDED') AS attended,
       count(*) FILTER (WHERE ps.treatment <> 'EXCLUDED') AS total, count(*) FILTER (WHERE ps.treatment = 'EXCLUDED') AS excluded
     FROM attendance_records a JOIN attendance_sessions s ON s.id = a.session_id AND s.status = 'SUBMITTED'
     JOIN course_offerings o ON o.id = a.offering_id
     JOIN attendance_policy_statuses ps ON ps.policy_id = o.policy_id AND ps.status = a.status
     WHERE a.student_id = $1 GROUP BY a.offering_id)
   SELECT m.offering_id, m.is_registered, c.code AS course_code, c.name AS course_name, o.section, o.semester_id,
     o.department_id, sem.term, y.name AS academic_year, pol.required_percent, pol.warning_percent,
     COALESCE(k.attended, 0) AS attended, COALESCE(k.total, 0) AS total, COALESCE(k.excluded, 0) AS excluded,
     (SELECT count(*) FROM attendance_sessions s JOIN course_registrations r ON r.offering_id = s.offering_id
        AND r.student_id = $1 AND r.status IN ('ACTIVE','WITHDRAWN') AND r.effective_from <= s.class_date
        AND (r.effective_to IS NULL OR r.effective_to > s.class_date)
      WHERE s.offering_id = m.offering_id AND s.status = 'SUBMITTED'
        AND NOT EXISTS (SELECT 1 FROM attendance_records a WHERE a.session_id = s.id AND a.student_id = $1)) AS not_recorded
   FROM mine m JOIN course_offerings o ON o.id = m.offering_id JOIN courses c ON c.id = o.course_id
   JOIN semesters sem ON sem.id = o.semester_id JOIN academic_years y ON y.id = sem.academic_year_id
   JOIN attendance_policies pol ON pol.id = o.policy_id LEFT JOIN counted k ON k.offering_id = m.offering_id
   WHERE ${visible} ORDER BY sem.start_date DESC, c.code`, p.values)).rows);
}

module.exports = {
  list, findById, lock, findOverlap, create, listRoster, listStudents, createRecords, markSubmitted, cancel, setLocked,
  unlock, findRecord, findRecordOf, updateRecord, listSlotsFor, findSlot, countsForStudent,
};
