const { toEntity, toEntities } = require('../models/rowMapper');
const { Params, searchCondition, allOf, pagedQuery } = require('./sql');

const SELECT = `e.id, e.external_course_id, e.student_id, e.semester_id, e.status, x.provider, x.code, x.title, x.duration_weeks,
  s.roll_number, u.full_name AS student_name, sem.term, y.name AS academic_year, k.completed_on, k.score, k.certificate_no`;
const FROM = `external_course_enrollments e JOIN external_courses x ON x.id = e.external_course_id
  JOIN students s ON s.id = e.student_id JOIN users u ON u.id = s.user_id
  JOIN semesters sem ON sem.id = e.semester_id JOIN academic_years y ON y.id = sem.academic_year_id
  LEFT JOIN external_course_completions k ON k.enrollment_id = e.id`;

async function list(db, instituteId, { q, status, page, pageSize }) {
  const p = new Params();
  const where = allOf([
    `x.institute_id = ${p.add(instituteId)}`, status === undefined ? null : `e.status = ${p.add(status)}`,
    searchCondition(p, ['s.roll_number', 'u.full_name', 'x.code', 'x.title'], q),
  ]);
  return pagedQuery(db, { select: SELECT, from: FROM, where, orderBy: 's.roll_number, x.code, e.id', params: p, page, pageSize });
}

const listForStudent = async (db, studentId) => toEntities((await db.query(
  `SELECT ${SELECT} FROM ${FROM} WHERE e.student_id = $1 ORDER BY sem.start_date DESC, x.code`, [studentId])).rows);

const findById = async (db, instituteId, id) => toEntity((await db.query(
  `SELECT ${SELECT} FROM ${FROM} WHERE x.institute_id = $1 AND e.id = $2 FOR UPDATE OF e`, [instituteId, id])).rows[0]);

async function create(db, { externalCourseId, studentId, semesterId, createdBy }) {
  const { rows } = await db.query(
    `INSERT INTO external_course_enrollments (external_course_id, student_id, semester_id, created_by)
     VALUES ($1, $2, $3, $4) RETURNING id`, [externalCourseId, studentId, semesterId, createdBy]);
  return rows[0].id;
}

const setStatus = (db, id, status) => db.query('UPDATE external_course_enrollments SET status = $2 WHERE id = $1', [id, status]);

const createCompletion = (db, id, { completedOn, score, certificateNo, recordedBy }) => db.query(
  `INSERT INTO external_course_completions (enrollment_id, completed_on, score, certificate_no, recorded_by)
   VALUES ($1, $2, $3, $4, $5)`, [id, completedOn, score ?? null, certificateNo ?? null, recordedBy]);

module.exports = { list, listForStudent, findById, create, setStatus, createCompletion };
