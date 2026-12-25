const { toEntity, toEntities } = require('../models/rowMapper');
const { Params, searchCondition, allOf, pagedQuery, offeringScope } = require('./sql');

const SELECT = `r.id, r.student_id, r.offering_id, r.category, r.status, r.effective_from, r.effective_to, r.source,
  r.decision_note, r.withdrawal_reason, r.exception_reason, r.created_at,
  s.roll_number, u.full_name AS student_name, sd.code AS student_department_code,
  c.code AS course_code, c.name AS course_name, c.credits, o.section, o.finalized_at, o.semester_id, o.department_id,
  sem.term, y.name AS academic_year, sem.status AS semester_status`;
const FROM = `course_registrations r JOIN students s ON s.id = r.student_id JOIN users u ON u.id = s.user_id
  JOIN batches b ON b.id = s.batch_id JOIN programmes p ON p.id = b.programme_id JOIN departments sd ON sd.id = p.department_id
  JOIN course_offerings o ON o.id = r.offering_id JOIN courses c ON c.id = o.course_id
  JOIN semesters sem ON sem.id = o.semester_id JOIN academic_years y ON y.id = sem.academic_year_id`;

/** HODs also see their own department's students in other departments' offerings. */
function visibleTo(p, scope) {
  if (scope.all) return null;
  return `(${offeringScope(p, scope)} OR sd.id = ANY(${p.add(scope.departmentIds)}::bigint[]))`;
}

async function list(db, instituteId, scope, { q, offeringId, studentId, semesterId, status, page, pageSize }) {
  const p = new Params();
  const eq = (column, value) => (value === undefined ? null : `${column} = ${p.add(value)}`);
  const where = allOf([
    `y.institute_id = ${p.add(instituteId)}`, visibleTo(p, scope),
    eq('r.offering_id', offeringId), eq('r.student_id', studentId), eq('o.semester_id', semesterId), eq('r.status', status),
    searchCondition(p, ['s.roll_number', 'u.full_name', 'c.code'], q),
  ]);
  return pagedQuery(db, { select: SELECT, from: FROM, where, orderBy: 's.roll_number, c.code, r.id', params: p, page, pageSize });
}

async function listForStudent(db, studentId) {
  const { rows } = await db.query(
    `SELECT ${SELECT}, sem.end_date AS semester_end,
            o.finalized_at IS NULL AND now() < COALESCE(o.registration_closes_at, sem.registration_closes_at) AS is_open,
            ARRAY(SELECT fu.full_name::text FROM faculty_assignments fa JOIN faculty f ON f.id = fa.faculty_id
                  JOIN users fu ON fu.id = f.user_id
                  WHERE fa.offering_id = o.id AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE)) AS faculty_names
     FROM ${FROM} WHERE r.student_id = $1 ORDER BY sem.start_date DESC, c.code, r.id`, [studentId]);
  return toEntities(rows);
}

async function findById(db, instituteId, id) {
  const { rows } = await db.query(
    `SELECT ${SELECT} FROM ${FROM} WHERE y.institute_id = $1 AND r.id = $2`, [instituteId, id]);
  return toEntity(rows[0]);
}

const lock = (db, id) => db.query('SELECT 1 FROM course_registrations WHERE id = $1 FOR UPDATE', [id]);

/** For each student: whether they hold a live registration, and when their last one ended. */
async function historyFor(db, offeringId, studentIds) {
  const { rows } = await db.query(
    `SELECT student_id, bool_or(status IN ('PENDING','ACTIVE')) AS is_live, max(effective_to) AS last_ended
     FROM course_registrations WHERE offering_id = $1 AND student_id = ANY($2::bigint[]) GROUP BY student_id`,
    [offeringId, studentIds]);
  return new Map(toEntities(rows).map((r) => [r.studentId, r]));
}

/** Inserts many registrations and returns [{ id, studentId, ... }]. */
async function createMany(db, rows) {
  if (!rows.length) return [];
  const result = await db.query(
    `INSERT INTO course_registrations (student_id, offering_id, category, status, effective_from, source, requested_by, exception_reason)
     SELECT i."studentId", i."offeringId", i.category, i.status, i."effectiveFrom", i.source, i."requestedBy", i."exceptionReason"
     FROM jsonb_to_recordset($1::jsonb) AS i ("studentId" bigint, "offeringId" bigint, category text, status text,
       "effectiveFrom" date, source text, "requestedBy" bigint, "exceptionReason" text)
     RETURNING id, student_id, offering_id, category, status, effective_from`, [JSON.stringify(rows)]);
  return toEntities(result.rows);
}

const decide = (db, id, { status, effectiveFrom, note, decidedBy }) => db.query(
  `UPDATE course_registrations SET status = $2, effective_from = $3, decision_note = $4, decided_by = $5, decided_at = now()
   WHERE id = $1`, [id, status, effectiveFrom ?? null, note ?? null, decidedBy]);

const cancel = (db, id) => db.query(`UPDATE course_registrations SET status = 'CANCELLED' WHERE id = $1`, [id]);

const withdraw = (db, id, { effectiveTo, reason, withdrawnBy, exceptionReason }) => db.query(
  `UPDATE course_registrations SET status = 'WITHDRAWN', effective_to = $2, withdrawal_reason = $3, withdrawn_by = $4,
     exception_reason = COALESCE($5, exception_reason) WHERE id = $1`, [id, effectiveTo, reason, withdrawnBy, exceptionReason ?? null]);

const update = (db, id, { category, effectiveFrom, exceptionReason }) => db.query(
  `UPDATE course_registrations SET category = $2, effective_from = $3, exception_reason = COALESCE($4, exception_reason)
   WHERE id = $1`, [id, category, effectiveFrom, exceptionReason ?? null]);

module.exports = {
  list, listForStudent, findById, lock, historyFor, createMany, decide, cancel, withdraw, update,
};
