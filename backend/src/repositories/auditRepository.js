const { toEntities } = require('../models/rowMapper');

const json = (value) => (value === undefined || value === null ? null : JSON.stringify(value));

async function insert(db, entry) {
  await db.query(
    `INSERT INTO audit_logs (institute_id, actor_id, action, entity_type, entity_id,
                             old_value, new_value, reason, request_id, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [entry.instituteId, entry.actorId ?? null, entry.action, entry.entityType, entry.entityId ?? null,
      json(entry.oldValue), json(entry.newValue), entry.reason ?? null, entry.requestId ?? null, entry.ip ?? null]);
}

/** Writes many entries that share a user and request, in one statement. */
async function insertMany(db, { instituteId, actorId, requestId, ip, action, entityType, reason }, items) {
  if (!items.length) return;
  await db.query(
    `INSERT INTO audit_logs (institute_id, actor_id, action, entity_type, entity_id, old_value, new_value,
                             reason, request_id, ip_address)
     SELECT $1, $2, $3, $4, i."entityId", i."oldValue", i."newValue", $5, $6, $7
     FROM jsonb_to_recordset($8::jsonb) AS i ("entityId" bigint, "oldValue" jsonb, "newValue" jsonb)`,
    [instituteId, actorId ?? null, action, entityType, reason ?? null, requestId ?? null, ip ?? null, JSON.stringify(items)]);
}

/** Dates are whole days in India; `to` is included. */
async function list(db, instituteId, { action, entityType, entityId, actorId, from, to, page, pageSize }) {
  const params = [instituteId, action || null, entityType || null, entityId ?? null, actorId ?? null, from ?? null, to ?? null];
  const where = `a.institute_id = $1
    AND ($2::text IS NULL OR a.action = $2)
    AND ($3::text IS NULL OR a.entity_type = $3)
    AND ($4::bigint IS NULL OR a.entity_id = $4)
    AND ($5::bigint IS NULL OR a.actor_id = $5)
    AND ($6::date IS NULL OR a.created_at >= $6::date::timestamp AT TIME ZONE 'Asia/Kolkata')
    AND ($7::date IS NULL OR a.created_at < ($7::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`;
  const total = await db.query(`SELECT count(*) AS n FROM audit_logs a WHERE ${where}`, params);
  const { rows } = await db.query(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.old_value, a.new_value, a.reason,
            a.request_id, host(a.ip_address) AS ip_address, a.created_at,
            a.actor_id, u.full_name AS actor_name, u.email AS actor_email
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
     WHERE ${where} ORDER BY a.created_at DESC, a.id DESC LIMIT $8 OFFSET $9`,
    [...params, pageSize, (page - 1) * pageSize]);
  return { items: toEntities(rows), total: total.rows[0].n };
}

async function listActions(db, instituteId) {
  const { rows } = await db.query(
    'SELECT DISTINCT action FROM audit_logs WHERE institute_id = $1 ORDER BY action', [instituteId]);
  return rows.map((r) => r.action);
}

module.exports = { insert, insertMany, list, listActions };
