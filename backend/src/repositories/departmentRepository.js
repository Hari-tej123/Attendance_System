const { toEntity, toEntities } = require('../models/rowMapper');

const COLUMNS = 'id, code, name, is_active, created_at, updated_at';

async function list(db, instituteId, { active, page, pageSize }) {
  const params = [instituteId, active ?? null];
  const where = 'institute_id = $1 AND ($2::boolean IS NULL OR is_active = $2)';
  const total = await db.query(`SELECT count(*) AS n FROM departments WHERE ${where}`, params);
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM departments WHERE ${where} ORDER BY name, id LIMIT $3 OFFSET $4`,
    [...params, pageSize, (page - 1) * pageSize]);
  return { items: toEntities(rows), total: total.rows[0].n };
}

async function findById(db, instituteId, id, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM departments WHERE institute_id = $1 AND id = $2 ${lock ? 'FOR UPDATE' : ''}`,
    [instituteId, id]);
  return toEntity(rows[0]);
}

async function codeExists(db, instituteId, code, exceptId = null) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM departments WHERE institute_id = $1 AND code = $2 AND id IS DISTINCT FROM $3::bigint',
    [instituteId, code, exceptId]);
  return rowCount > 0;
}

async function create(db, instituteId, { code, name }) {
  const { rows } = await db.query(
    `INSERT INTO departments (institute_id, code, name) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
    [instituteId, code, name]);
  return toEntity(rows[0]);
}

async function update(db, id, { code, name, isActive }) {
  const { rows } = await db.query(
    `UPDATE departments SET code = $2, name = $3, is_active = $4 WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, code, name, isActive]);
  return toEntity(rows[0]);
}

module.exports = { list, findById, codeExists, create, update };
