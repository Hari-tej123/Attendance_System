const { toEntity } = require('../models/rowMapper');

async function create(db, { userId, familyId, tokenHash, expiresAt }) {
  await db.query(
    'INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)',
    [userId, familyId, tokenHash, expiresAt]);
}

async function lockByHash(db, tokenHash) {
  const { rows } = await db.query(
    `SELECT t.*, t.expires_at <= now() AS is_expired,
            t.rotated_at > now() - interval '10 seconds' AS just_rotated,
            u.status AS user_status, u.institute_id
     FROM refresh_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1 FOR UPDATE OF t`, [tokenHash]);
  return toEntity(rows[0]);
}

async function markRotated(db, id) {
  await db.query('UPDATE refresh_tokens SET rotated_at = now() WHERE id = $1', [id]);
}

async function revokeFamily(db, familyId) {
  await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [familyId]);
}

async function revokeAllForUser(db, userId) {
  await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
}

async function deleteExpiredForUser(db, userId) {
  await db.query('DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at <= now()', [userId]);
}

module.exports = { create, lockByHash, markRotated, revokeFamily, revokeAllForUser, deleteExpiredForUser };
