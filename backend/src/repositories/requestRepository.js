const { toEntity, toEntities } = require('../models/rowMapper');
const { Params, searchCondition, allOf, pagedQuery, offeringScope } = require('./sql');

const SELECT = `q.id, q.record_id, q.student_id, q.existing_status, q.requested_status, q.reason, q.status, q.escalated_at, q.decided_at,
  q.decision_note, q.created_at, a.status AS current_status, a.session_id, s.class_date, to_char(s.start_time, 'HH24:MI') AS start_time,
  s.topic, s.status AS session_status, s.offering_id, o.department_id, o.policy_id, o.section, c.code AS course_code, c.name AS course_name,
  sem.status AS semester_status, st.roll_number, u.full_name AS student_name, du.full_name AS decided_by_name,
  (SELECT x.file_name FROM attendance_request_documents x WHERE x.request_id = q.id) AS document_name`;
const FROM = `attendance_requests q JOIN attendance_records a ON a.id = q.record_id JOIN attendance_sessions s ON s.id = a.session_id
  JOIN course_offerings o ON o.id = s.offering_id JOIN courses c ON c.id = o.course_id JOIN semesters sem ON sem.id = o.semester_id
  JOIN students st ON st.id = q.student_id JOIN users u ON u.id = st.user_id LEFT JOIN users du ON du.id = q.decided_by`;

const assigned = (facultyId) => `EXISTS (SELECT 1 FROM faculty_assignments fa WHERE fa.offering_id = o.id AND fa.faculty_id = ${facultyId}
  AND fa.start_date <= CURRENT_DATE AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE))`;

/** Requests that wait for this user. requestService.mayDecide has the same rule for one request. */
function waitingFor(p, scope) {
  const facultyId = `${p.add(scope.facultyId)}::bigint`;
  const pending = `(q.status = 'PENDING' AND ${assigned(facultyId)})`;
  const asHod = `(q.status = 'ESCALATED' AND o.department_id = ANY(${p.add(scope.departmentIds)}::bigint[]) AND NOT ${assigned(facultyId)})`;
  // Administrators step in when no HOD can decide.
  const asAdmin = `(q.status = 'ESCALATED' AND NOT EXISTS (SELECT 1 FROM hod_assignments h JOIN faculty f ON f.id = h.faculty_id
    JOIN users hu ON hu.id = f.user_id AND hu.status = 'ACTIVE' WHERE h.department_id = o.department_id AND h.start_date <= CURRENT_DATE
    AND (h.end_date IS NULL OR h.end_date > CURRENT_DATE) AND NOT ${assigned('h.faculty_id')}))`;
  return `(${[pending, asHod, scope.all && asAdmin].filter(Boolean).join(' OR ')})`;
}

/** studentId limits the list to one student's own requests; otherwise scope applies. */
async function list(db, instituteId, scope, { studentId, q, status, offeringId, waiting, page, pageSize }) {
  const p = new Params();
  const where = allOf([
    `st.institute_id = ${p.add(instituteId)}`,
    studentId === undefined ? offeringScope(p, scope) : `q.student_id = ${p.add(studentId)}`,
    status ? `q.status = ${p.add(status)}` : null, offeringId ? `o.id = ${p.add(offeringId)}` : null,
    waiting ? waitingFor(p, scope) : null, searchCondition(p, ['c.code', 'c.name', 'st.roll_number', 'u.full_name'], q),
  ]);
  return pagedQuery(db, { select: SELECT, from: FROM, where, orderBy: waiting ? 'q.created_at, q.id' : 'q.created_at DESC, q.id DESC', params: p, page, pageSize });
}

/** With a scope, returns null for a request the user may not see. */
async function findById(db, instituteId, id, scope = { all: true }) {
  const p = new Params();
  const where = allOf([`st.institute_id = ${p.add(instituteId)}`, `q.id = ${p.add(id)}`, offeringScope(p, scope)]);
  return toEntity((await db.query(`SELECT ${SELECT} FROM ${FROM} WHERE ${where}`, p.values)).rows[0]);
}

const lock = (db, id) => db.query('SELECT 1 FROM attendance_requests WHERE id = $1 FOR UPDATE', [id]);

const latestFor = async (db, recordId) => toEntity((await db.query(
  `SELECT id, status FROM attendance_requests WHERE record_id = $1 AND status <> 'CANCELLED' ORDER BY id DESC LIMIT 1`, [recordId])).rows[0]);

async function create(db, { recordId, studentId, existingStatus, requestedStatus, reason }) {
  const { rows } = await db.query(
    `INSERT INTO attendance_requests (record_id, student_id, existing_status, requested_status, reason)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`, [recordId, studentId, existingStatus, requestedStatus, reason]);
  return rows[0].id;
}

const setEscalated = (db, id) => db.query(
  `UPDATE attendance_requests SET status = 'ESCALATED', escalated_at = now(), decided_by = NULL, decided_at = NULL, decision_note = NULL WHERE id = $1`, [id]);
const setCancelled = (db, id) => db.query(`UPDATE attendance_requests SET status = 'CANCELLED' WHERE id = $1`, [id]);
const setDecision = (db, id, { status, userId, note }) => db.query(
  'UPDATE attendance_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1', [id, status, userId, note]);

const addHistory = (db, { requestId, fromStatus = null, toStatus, actorId = null, note = null }) => db.query(
  'INSERT INTO attendance_request_history (request_id, from_status, to_status, actor_id, note) VALUES ($1, $2, $3, $4, $5)',
  [requestId, fromStatus, toStatus, actorId, note]);
const listHistory = async (db, requestId) => toEntities((await db.query(
  `SELECT h.from_status, h.to_status, h.note, h.created_at, u.full_name AS actor_name FROM attendance_request_history h
   LEFT JOIN users u ON u.id = h.actor_id WHERE h.request_id = $1 ORDER BY h.id`, [requestId])).rows);

const addDocument = (db, requestId, { fileName, contentType, content }) => db.query(
  'INSERT INTO attendance_request_documents (request_id, file_name, content_type, content) VALUES ($1, $2, $3, $4)', [requestId, fileName, contentType, content]);
const findDocument = async (db, requestId) => toEntity((await db.query(
  'SELECT file_name, content_type, content FROM attendance_request_documents WHERE request_id = $1', [requestId])).rows[0]);

/** Requests that faculty left undecided for longer than the policy allows. */
const listOverdue = async (db) => (await db.query(
  `SELECT q.id, st.institute_id AS "instituteId" FROM attendance_requests q JOIN attendance_records a ON a.id = q.record_id
   JOIN course_offerings o ON o.id = a.offering_id JOIN attendance_policies p ON p.id = o.policy_id JOIN students st ON st.id = q.student_id
   WHERE q.status = 'PENDING' AND q.created_at < now() - make_interval(days => p.escalate_after_days::int) ORDER BY q.id`)).rows;

module.exports = {
  list, findById, lock, latestFor, create, setEscalated, setCancelled, setDecision, addHistory, listHistory, addDocument, findDocument, listOverdue,
};
