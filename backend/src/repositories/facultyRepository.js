const { toEntity, toEntities } = require('../models/rowMapper');
const { Params, searchCondition, allOf, pagedQuery } = require('./sql');

const SELECT = `f.id, f.user_id, f.faculty_code, f.department_id, f.designation, u.full_name, u.email, u.status,
  u.status = 'ACTIVE' AS is_active, d.code AS department_code, d.name AS department_name`;
const FROM = 'faculty f JOIN users u ON u.id = f.user_id JOIN departments d ON d.id = f.department_id';

async function list(db, instituteId, scope, { q, departmentId, status, page, pageSize }) {
  const p = new Params();
  const where = allOf([
    `f.institute_id = ${p.add(instituteId)}`,
    scope.all ? null : `f.department_id = ANY(${p.add(scope.departmentIds)}::bigint[])`,
    departmentId === undefined ? null : `f.department_id = ${p.add(departmentId)}`,
    status === undefined ? null : `u.status = ${p.add(status)}`,
    searchCondition(p, ['f.faculty_code', 'u.full_name', 'u.email'], q),
  ]);
  return pagedQuery(db, { select: SELECT, from: FROM, where, orderBy: 'u.full_name, f.id', params: p, page, pageSize });
}

async function findById(db, instituteId, id, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT ${SELECT} FROM ${FROM} WHERE f.institute_id = $1 AND f.id = $2 ${lock ? 'FOR UPDATE OF f' : ''}`, [instituteId, id]);
  return toEntity(rows[0]);
}

async function findByUserId(db, userId) {
  return toEntity((await db.query(`SELECT ${SELECT} FROM ${FROM} WHERE f.user_id = $1`, [userId])).rows[0]);
}

async function existingCodes(db, instituteId, codes) {
  const { rows } = await db.query(
    'SELECT faculty_code FROM faculty WHERE institute_id = $1 AND faculty_code = ANY($2::text[])', [instituteId, codes]);
  return toEntities(rows).map((r) => r.facultyCode);
}

async function create(db, { userId, instituteId, facultyCode, departmentId, designation }) {
  const { rows } = await db.query(
    `INSERT INTO faculty (user_id, institute_id, faculty_code, department_id, designation)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, instituteId, facultyCode, departmentId, designation]);
  return rows[0].id;
}

async function update(db, id, { facultyCode, departmentId, designation }) {
  await db.query('UPDATE faculty SET faculty_code = $2, department_id = $3, designation = $4 WHERE id = $1',
    [id, facultyCode, departmentId, designation]);
}

module.exports = { list, findById, findByUserId, existingCodes, create, update };
