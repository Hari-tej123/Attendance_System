const { toEntity, toEntities } = require('../models/rowMapper');

const COLUMNS = 'u.id, u.institute_id, u.email, u.full_name, u.status, u.must_change_password, u.last_login_at, u.created_at';
const ROLE_LIST = `ARRAY(SELECT r.code::text FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                         WHERE ur.user_id = u.id ORDER BY r.id) AS roles`;

/** The user behind a live session, with roles and permissions; null once the session has ended. */
async function findBySession(db, userId, familyId) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS}, ${ROLE_LIST},
            ARRAY(SELECT DISTINCT p.code::text FROM user_roles ur
                  JOIN role_permissions rp ON rp.role_id = ur.role_id
                  JOIN permissions p ON p.id = rp.permission_id
                  WHERE ur.user_id = u.id ORDER BY 1) AS permissions
     FROM users u
     WHERE u.id = $1 AND EXISTS (
       SELECT 1 FROM refresh_tokens t
       WHERE t.user_id = u.id AND t.family_id = $2
         AND t.rotated_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > now())`,
    [userId, familyId],
  );
  return toEntity(rows[0]);
}

async function findCredentialsByEmail(db, email) {
  const { rows } = await db.query(
    'SELECT id, institute_id, status, must_change_password, password_hash FROM users WHERE email = $1', [email]);
  return toEntity(rows[0]);
}

async function lockCredentials(db, id) {
  const { rows } = await db.query('SELECT id, password_hash FROM users WHERE id = $1 FOR UPDATE', [id]);
  return toEntity(rows[0]);
}

async function findById(db, instituteId, id, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS}, ${ROLE_LIST} FROM users u
     WHERE u.institute_id = $1 AND u.id = $2 ${lock ? 'FOR UPDATE OF u' : ''}`, [instituteId, id]);
  return toEntity(rows[0]);
}

async function emailExists(db, email, exceptId = null) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM users WHERE email = $1 AND id IS DISTINCT FROM $2::bigint', [email, exceptId]);
  return rowCount > 0;
}

async function create(db, { instituteId, email, fullName, passwordHash, mustChangePassword }) {
  const { rows } = await db.query(
    `INSERT INTO users (institute_id, email, full_name, password_hash, must_change_password)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [instituteId, email, fullName, passwordHash, mustChangePassword]);
  return rows[0].id;
}

async function updateProfile(db, id, { email, fullName }) {
  await db.query('UPDATE users SET email = $2, full_name = $3 WHERE id = $1', [id, email, fullName]);
}

async function updateStatus(db, id, status) {
  await db.query('UPDATE users SET status = $2 WHERE id = $1', [id, status]);
}

async function updatePassword(db, id, passwordHash, mustChangePassword) {
  await db.query('UPDATE users SET password_hash = $2, must_change_password = $3 WHERE id = $1',
    [id, passwordHash, mustChangePassword]);
}

async function recordLogin(db, id) {
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [id]);
}

async function replaceRoles(db, id, roles, grantedBy) {
  await db.query(
    `DELETE FROM user_roles WHERE user_id = $1
       AND role_id NOT IN (SELECT id FROM roles WHERE code = ANY($2::text[]))`, [id, roles]);
  await db.query(
    `INSERT INTO user_roles (user_id, role_id, granted_by)
     SELECT $1, id, $3 FROM roles WHERE code = ANY($2::text[])
     ON CONFLICT DO NOTHING`, [id, roles, grantedBy]);
}

async function list(db, instituteId, { q, role, status, page, pageSize }) {
  const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
  const where = `u.institute_id = $1
    AND ($2::text IS NULL OR u.full_name ILIKE $2 OR u.email ILIKE $2)
    AND ($3::text IS NULL OR u.status = $3)
    AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                                     WHERE ur.user_id = u.id AND r.code = $4))`;
  const params = [instituteId, pattern, status ?? null, role ?? null];
  const total = await db.query(`SELECT count(*) AS n FROM users u WHERE ${where}`, params);
  const { rows } = await db.query(
    `SELECT ${COLUMNS}, ${ROLE_LIST} FROM users u WHERE ${where}
     ORDER BY u.full_name, u.id LIMIT $5 OFFSET $6`, [...params, pageSize, (page - 1) * pageSize]);
  return { items: toEntities(rows), total: total.rows[0].n };
}

async function findProfiles(db, id) {
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM students WHERE user_id = $1) AS is_student,
            EXISTS (SELECT 1 FROM faculty WHERE user_id = $1) AS is_faculty`, [id]);
  return toEntity(rows[0]);
}

/** Which of these addresses are already used by an account. */
async function existingEmails(db, emails) {
  const { rows } = await db.query('SELECT email FROM users WHERE email = ANY($1::text[])', [emails]);
  return rows.map((r) => r.email);
}

module.exports = {
  findProfiles, existingEmails,
  findBySession, findCredentialsByEmail, lockCredentials, findById, emailExists, create,
  updateProfile, updateStatus, updatePassword, recordLogin, replaceRoles, list,
};
