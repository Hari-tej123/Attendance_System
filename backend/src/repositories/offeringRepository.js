const { toEntity, toEntities } = require('../models/rowMapper');
const { Params, searchCondition, allOf, pagedQuery, offeringScope } = require('./sql');

// An offering's own registration dates win over the semester's.
const SELECT = `o.id, o.course_id, o.semester_id, o.department_id, o.batch_id, o.section, o.capacity,
  o.registration_opens_at, o.registration_closes_at, o.requires_approval, o.delivery_mode, o.policy_id,
  o.status, o.finalized_at, c.code AS course_code, c.name AS course_name, c.category AS course_category, c.credits,
  d.code AS department_code, d.name AS department_name, b.name AS batch_name, ap.name AS policy_name,
  sem.term, y.name AS academic_year, sem.status AS semester_status,
  sem.start_date AS semester_start, sem.end_date AS semester_end,
  COALESCE(o.registration_opens_at, sem.registration_opens_at) AS opens_at,
  COALESCE(o.registration_closes_at, sem.registration_closes_at) AS closes_at,
  now() >= COALESCE(o.registration_opens_at, sem.registration_opens_at)
    AND now() < COALESCE(o.registration_closes_at, sem.registration_closes_at) AS in_registration_period,
  (SELECT count(*) FROM course_registrations r WHERE r.offering_id = o.id AND r.status = 'ACTIVE') AS active_count,
  (SELECT count(*) FROM course_registrations r WHERE r.offering_id = o.id AND r.status = 'PENDING') AS pending_count,
  ARRAY(SELECT u.full_name::text FROM faculty_assignments fa JOIN faculty f ON f.id = fa.faculty_id JOIN users u ON u.id = f.user_id
        WHERE fa.offering_id = o.id AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE) ORDER BY u.full_name) AS faculty_names`;
const FROM = `course_offerings o JOIN courses c ON c.id = o.course_id JOIN departments d ON d.id = o.department_id
  JOIN semesters sem ON sem.id = o.semester_id JOIN academic_years y ON y.id = sem.academic_year_id
  JOIN attendance_policies ap ON ap.id = o.policy_id LEFT JOIN batches b ON b.id = o.batch_id`;

async function list(db, instituteId, scope, { q, semesterId, departmentId, courseId, status, finalized, page, pageSize }) {
  const p = new Params();
  const eq = (column, value) => (value === undefined ? null : `${column} = ${p.add(value)}`);
  const where = allOf([
    `y.institute_id = ${p.add(instituteId)}`, offeringScope(p, scope),
    eq('o.semester_id', semesterId), eq('o.department_id', departmentId), eq('o.course_id', courseId), eq('o.status', status),
    finalized === undefined ? null : `(o.finalized_at IS NOT NULL) = ${p.add(finalized)}`,
    searchCondition(p, ['c.code', 'c.name'], q),
  ]);
  return pagedQuery(db, { select: SELECT, from: FROM, where, orderBy: 'sem.start_date DESC, c.code, o.section, o.id', params: p, page, pageSize });
}

/** With a scope, returns null for an offering the user may not see. */
async function findById(db, instituteId, id, scope = { all: true }) {
  const p = new Params();
  const where = allOf([`y.institute_id = ${p.add(instituteId)}`, `o.id = ${p.add(id)}`, offeringScope(p, scope)]);
  return toEntity((await db.query(`SELECT ${SELECT} FROM ${FROM} WHERE ${where}`, p.values)).rows[0]);
}

/**
 * Locks offerings in id order, then reads them. Two statements on purpose: the seat counts must
 * be read after the lock is held, or they could miss a registration that has just been saved.
 */
async function lockMany(db, instituteId, ids) {
  await db.query('SELECT 1 FROM course_offerings WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [ids]);
  const { rows } = await db.query(
    `SELECT ${SELECT} FROM ${FROM} WHERE y.institute_id = $1 AND o.id = ANY($2::bigint[]) ORDER BY o.id`, [instituteId, ids]);
  return toEntities(rows);
}

/** Keeps registrations of the offering unchanged until the transaction ends. */
const lockShared = (db, id) => db.query('SELECT 1 FROM course_offerings WHERE id = $1 FOR SHARE', [id]);

async function create(db, v) {
  const { rows } = await db.query(
    `INSERT INTO course_offerings (course_id, semester_id, department_id, batch_id, section, capacity,
       registration_opens_at, registration_closes_at, requires_approval, delivery_mode, policy_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [v.courseId, v.semesterId, v.departmentId, v.batchId ?? null, v.section ?? null, v.capacity,
      v.registrationOpensAt ?? null, v.registrationClosesAt ?? null, v.requiresApproval ?? false,
      v.deliveryMode ?? 'OFFLINE', v.policyId]);
  return rows[0].id;
}

async function update(db, id, v) {
  await db.query(
    `UPDATE course_offerings SET batch_id = $2, section = $3, capacity = $4, registration_opens_at = $5,
       registration_closes_at = $6, requires_approval = $7, delivery_mode = $8, policy_id = $9, status = $10 WHERE id = $1`,
    [id, v.batchId, v.section, v.capacity, v.registrationOpensAt, v.registrationClosesAt, v.requiresApproval,
      v.deliveryMode, v.policyId, v.status]);
}

const finalize = (db, ids, userId) => db.query(
  'UPDATE course_offerings SET finalized_at = now(), finalized_by = $2 WHERE id = ANY($1::bigint[])', [ids, userId]);

async function findPolicy(db, instituteId, id = null) {
  const { rows } = await db.query(
    `SELECT id, name, is_active FROM attendance_policies
     WHERE institute_id = $1 AND CASE WHEN $2::bigint IS NULL THEN is_default ELSE id = $2 END`, [instituteId, id]);
  return toEntity(rows[0]);
}

const listRules = async (db, offeringId) => toEntities((await db.query(
  `SELECT e.id, e.category, e.department_id, e.programme_id, e.batch_id, e.semester_no, e.section,
          d.code AS department_code, p.code AS programme_code, pd.code AS programme_department_code, b.name AS batch_name
   FROM course_eligibility_rules e LEFT JOIN departments d ON d.id = e.department_id
   LEFT JOIN programmes p ON p.id = e.programme_id LEFT JOIN departments pd ON pd.id = p.department_id
   LEFT JOIN batches b ON b.id = e.batch_id
   WHERE e.offering_id = $1 ORDER BY e.id`, [offeringId])).rows);

async function replaceRules(db, offeringId, rules) {
  await db.query('DELETE FROM course_eligibility_rules WHERE offering_id = $1', [offeringId]);
  for (const r of rules) {
    await db.query(
      `INSERT INTO course_eligibility_rules (offering_id, category, department_id, programme_id, batch_id, semester_no, section)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [offeringId, r.category, r.departmentId ?? null, r.programmeId ?? null, r.batchId ?? null, r.semesterNo ?? null, r.section ?? null]);
  }
}

const listAssignments = async (db, offeringId) => toEntities((await db.query(
  `SELECT fa.id, fa.faculty_id, fa.start_date, fa.end_date, f.faculty_code, u.full_name, u.email, d.code AS department_code
   FROM faculty_assignments fa JOIN faculty f ON f.id = fa.faculty_id JOIN users u ON u.id = f.user_id
   JOIN departments d ON d.id = f.department_id
   WHERE fa.offering_id = $1 ORDER BY fa.start_date, fa.id`, [offeringId])).rows);

async function createAssignment(db, { offeringId, facultyId, startDate, endDate, assignedBy }) {
  const { rows } = await db.query(
    `INSERT INTO faculty_assignments (offering_id, faculty_id, start_date, end_date, assigned_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`, [offeringId, facultyId, startDate, endDate ?? null, assignedBy]);
  return rows[0].id;
}

const setAssignmentEnd = (db, id, endDate) => db.query('UPDATE faculty_assignments SET end_date = $2 WHERE id = $1', [id, endDate]);

/** Whether the faculty member is assigned to the offering on a date. */
const isAssigned = async (db, offeringId, facultyId, date) => (await db.query(
  `SELECT 1 FROM faculty_assignments WHERE offering_id = $1 AND faculty_id = $2
     AND start_date <= $3 AND (end_date IS NULL OR end_date > $3)`, [offeringId, facultyId, date])).rowCount > 0;

/** Offerings a student could register for: open now, not core, and not already held. */
async function listOpenForSelfRegistration(db, studentId) {
  const { rows } = await db.query(
    `SELECT ${SELECT} FROM ${FROM}
     WHERE o.status = 'ACTIVE' AND o.finalized_at IS NULL AND sem.status <> 'CLOSED'
       AND now() >= COALESCE(o.registration_opens_at, sem.registration_opens_at)
       AND now() < COALESCE(o.registration_closes_at, sem.registration_closes_at)
       AND NOT EXISTS (SELECT 1 FROM course_registrations r WHERE r.offering_id = o.id AND r.student_id = $1
                       AND r.status IN ('PENDING','ACTIVE'))
     ORDER BY c.code, o.section LIMIT 500`, [studentId]);
  return toEntities(rows);
}

/** Matches import rows by course code, and by section and department when given. */
async function findForImport(db, semesterId) {
  const { rows } = await db.query(
    `SELECT o.id, c.code AS course_code, o.section, d.code AS department_code FROM course_offerings o
     JOIN courses c ON c.id = o.course_id JOIN departments d ON d.id = o.department_id
     WHERE o.semester_id = $1 AND o.status = 'ACTIVE'`, [semesterId]);
  return toEntities(rows);
}

module.exports = {
  list, findById, lockMany, lockShared, create, update, finalize, findPolicy, listRules, replaceRules, listAssignments,
  createAssignment, setAssignmentEnd, isAssigned, listOpenForSelfRegistration, findForImport,
};
