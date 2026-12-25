const { toEntity, toEntities } = require('../models/rowMapper');

const createToken = async (db, { sessionId, tokenHash, ttlSeconds, userId }) => (await db.query(
  `INSERT INTO qr_tokens (session_id, token_hash, expires_at, created_by)
   VALUES ($1, $2, now() + make_interval(secs => $3), $4) RETURNING expires_at`, [sessionId, tokenHash, ttlSeconds, userId])).rows[0].expires_at;

const revokeTokens = async (db, sessionId) => (await db.query(
  'UPDATE qr_tokens SET revoked_at = now() WHERE session_id = $1 AND revoked_at IS NULL AND expires_at > now()', [sessionId])).rowCount;

/** The database's clock decides, as it did when the token was made. */
const findToken = async (db, tokenHash) => toEntity((await db.query(
  `SELECT t.id, t.session_id, t.revoked_at IS NULL AND t.expires_at > clock_timestamp() AS is_valid
   FROM qr_tokens t WHERE t.token_hash = $1`, [tokenHash])).rows[0]);

/** False if the student already checked in to this class. */
const createClaim = async (db, { sessionId, studentId, tokenId }) => (await db.query(
  `INSERT INTO qr_claims (session_id, student_id, qr_token_id) VALUES ($1, $2, $3)
   ON CONFLICT (session_id, student_id) DO NOTHING`, [sessionId, studentId, tokenId])).rowCount > 0;

const listClaims = async (db, sessionId) => toEntities((await db.query(
  `SELECT k.student_id, st.roll_number, u.full_name, k.claimed_at FROM qr_claims k JOIN students st ON st.id = k.student_id
   JOIN users u ON u.id = st.user_id WHERE k.session_id = $1 ORDER BY k.claimed_at DESC, k.id DESC`, [sessionId])).rows);

module.exports = { createToken, revokeTokens, findToken, createClaim, listClaims };
