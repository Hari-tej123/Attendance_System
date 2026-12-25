const { pool } = require('../config/db');
const auditRepository = require('../repositories/auditRepository');

/**
 * Writes an audit entry using the caller's transaction, so the change and its record are saved
 * together. ctx is { user, requestId, ip }; never pass passwords or tokens in the values.
 */
function record(client, ctx, { action, entityType, entityId, oldValue, newValue, reason, instituteId, actorId }) {
  return auditRepository.insert(client, {
    instituteId: instituteId ?? ctx.user.instituteId,
    actorId: actorId ?? ctx.user?.id,
    requestId: ctx.requestId,
    ip: ctx.ip,
    action, entityType, entityId, oldValue, newValue, reason,
  });
}

/** One entry per item ({ entityId, oldValue, newValue }) for bulk changes. */
function recordMany(client, ctx, { action, entityType, reason }, items) {
  return auditRepository.insertMany(client, {
    instituteId: ctx.user.instituteId, actorId: ctx.user.id, requestId: ctx.requestId, ip: ctx.ip,
    action, entityType, reason,
  }, items);
}

const list = (ctx, filters) => auditRepository.list(pool, ctx.user.instituteId, filters);
const listActions = (ctx) => auditRepository.listActions(pool, ctx.user.instituteId);

module.exports = { record, recordMany, list, listActions };
