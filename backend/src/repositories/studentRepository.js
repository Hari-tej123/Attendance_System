const { toEntity, toEntities } = require('../models/rowMapper');
const { Params, searchCondition, allOf, pagedQuery } = require('./sql');

const SELECT = `s.id, s.user_id, s.roll_number, s.batch_id, s.current_semester_no, s.section,
  u.full_name, u.email, u.status, b.name AS batch_name, b.admission_year,
  p.id AS programme_id, p.code AS programme_code, p.name AS programme_name, p.duration_semesters,
  d.id AS department_id, d.code AS department_code, d.name AS department_name`;
const FROM = `students s JOIN users u ON u.id = s.user_id JOIN batches b ON b.id = s.batch_id
  JOIN programmes p ON p.id = b.programme_id JOIN departments d ON d.id = p.department_id`;

async function list(db, instituteId, scope, { q, departmentId, programmeId, batchId, semesterNo, section, status, page, pageSize }) {
  const p = new Params();
  const eq = (column, value) => (value === undefined ? null : `${column} = ${p.add(value)}`);
  const where = allOf([
    `s.institute_id = ${p.add(instituteId)}`,
    scope.all ? null : `d.id = ANY(${p.add(scope.departmentIds)}::bigint[])`,
    eq('d.id', departmentId), eq('p.id', programmeId), eq('b.id', batchId),
    eq('s.current_semester_no', semesterNo), eq('s.section', section), eq('u.status', status),
    searchCondition(p, ['s.roll_number', 'u.full_name', 'u.email'], q),
  ]);
  return pagedQuery(db, { select: SELECT, from: FROM, where, orderBy: 's.roll_number', params: p, page, pageSize });
}

async function findById(db, instituteId, id, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT ${SELECT} FROM ${FROM} WHERE s.institute_id = $1 AND s.id = $2 ${lock ? 'FOR UPDATE OF s' : ''}`, [instituteId, id]);
  return toEntity(rows[0]);
}

async function findByUserId(db, userId) {
  return toEntity((await db.query(`SELECT ${SELECT} FROM ${FROM} WHERE s.user_id = $1`, [userId])).rows[0]);
}

async function findByRollNumbers(db, instituteId, rollNumbers) {
  const { rows } = await db.query(
    `SELECT ${SELECT} FROM ${FROM} WHERE s.institute_id = $1 AND s.roll_number = ANY($2::text[])`, [instituteId, rollNumbers]);
  return toEntities(rows);
}

/** Locks students in id order, then reads them. Locked after the offerings, never before. */
async function lockMany(db, instituteId, ids) {
  await db.query('SELECT 1 FROM students WHERE id = ANY($1::bigint[]) ORDER BY id FOR NO KEY UPDATE', [ids]);
  const { rows } = await db.query(
    `SELECT ${SELECT} FROM ${FROM} WHERE s.institute_id = $1 AND s.id = ANY($2::bigint[]) ORDER BY s.roll_number`, [instituteId, ids]);
  return toEntities(rows);
}

/** Active students who match at least one of the offering's eligibility rules. */
async function findMatchingRules(db, offeringId) {
  const { rows } = await db.query(
    `SELECT ${SELECT} FROM ${FROM}
     WHERE u.status = 'ACTIVE' AND EXISTS (
       SELECT 1 FROM course_eligibility_rules e WHERE e.offering_id = $1
         AND (e.department_id IS NULL OR e.department_id = d.id)
         AND (e.programme_id IS NULL OR e.programme_id = p.id)
         AND (e.batch_id IS NULL OR e.batch_id = b.id)
         AND (e.semester_no IS NULL OR e.semester_no = s.current_semester_no)
         AND (e.section IS NULL OR e.section = s.section))
     ORDER BY s.roll_number`, [offeringId]);
  return toEntities(rows);
}

async function create(db, instituteId, { userId, rollNumber, batchId, currentSemesterNo, section }) {
  const { rows } = await db.query(
    `INSERT INTO students (user_id, institute_id, roll_number, batch_id, current_semester_no, section)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, instituteId, rollNumber, batchId, currentSemesterNo, section ?? null]);
  return rows[0].id;
}

async function update(db, id, { rollNumber, batchId, currentSemesterNo, section }) {
  await db.query(
    'UPDATE students SET roll_number = $2, batch_id = $3, current_semester_no = $4, section = $5 WHERE id = $1',
    [id, rollNumber, batchId, currentSemesterNo, section]);
}

/** Moves a batch's active students up one semester and returns their ids. */
async function promote(db, batchId, fromSemesterNo) {
  const { rows } = await db.query(
    `UPDATE students s SET current_semester_no = current_semester_no + 1
     FROM users u WHERE u.id = s.user_id AND u.status = 'ACTIVE' AND s.batch_id = $1 AND s.current_semester_no = $2
     RETURNING s.id`, [batchId, fromSemesterNo]);
  return rows.map((r) => r.id);
}

async function rollNumberPattern(db, instituteId) {
  return (await db.query('SELECT roll_number_pattern FROM institutes WHERE id = $1', [instituteId])).rows[0].roll_number_pattern;
}

module.exports = {
  list, findById, findByUserId, findByRollNumbers, lockMany, findMatchingRules, create, update, promote, rollNumberPattern,
};
