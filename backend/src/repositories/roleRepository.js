const { toEntity, toEntities } = require('../models/rowMapper');

const SELECT = `SELECT r.id, r.code, r.name,
  ARRAY(SELECT p.code::text FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
        WHERE rp.role_id = r.id ORDER BY p.code) AS permissions
  FROM roles r`;

const list = async (db) => toEntities((await db.query(`${SELECT} ORDER BY r.id`)).rows);
const findById = async (db, id) => toEntity((await db.query(`${SELECT} WHERE r.id = $1`, [id])).rows[0]);
const listPermissions = async (db) =>
  toEntities((await db.query('SELECT code, description FROM permissions ORDER BY code')).rows);

/** Serialises changes that affect who holds a role or what it may do. */
async function lockByCode(db, code) {
  await db.query('SELECT 1 FROM roles WHERE code = $1 FOR UPDATE', [code]);
}

async function lockById(db, id) {
  await db.query('SELECT 1 FROM roles WHERE id = $1 FOR UPDATE', [id]);
}

async function replacePermissions(db, roleId, codes) {
  await db.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
  await db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT $1, id FROM permissions WHERE code = ANY($2::text[])`, [roleId, codes]);
}

async function countActiveUsers(db, instituteId, code) {
  const { rows } = await db.query(
    `SELECT count(*) AS n FROM users u
     JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
     WHERE u.institute_id = $1 AND u.status = 'ACTIVE' AND r.code = $2`, [instituteId, code]);
  return rows[0].n;
}

module.exports = {
  list, findById, listPermissions, lockByCode, lockById, replacePermissions, countActiveUsers,
};
