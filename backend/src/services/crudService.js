const { pool, withTransaction } = require('../config/db');
const audit = require('./auditService');
const { badRequest, conflict, notFound } = require('../utils/errors');

const pick = (source, fields) => Object.fromEntries(fields.map((f) => [f, source[f]]));

/** Refuses a link to a record that is missing, in another institute or inactive. */
async function ensureReference(client, ctx, { repository, label }, field, id) {
  const found = await repository.findById(client, ctx.user.instituteId, id);
  if (!found || found.isActive === false) {
    throw badRequest('VALIDATION_ERROR', `Choose an active ${label}.`, [{ field, message: `Not an active ${label}` }]);
  }
  return found;
}

/**
 * Create, read and update for simple records, each change audited in its own transaction.
 *   references  { field: { repository, label } } checked when set or changed
 *   duplicate   { field, message } reported when the record already exists
 *   check       async (client, ctx, after, before) for rules that need the whole record
 */
module.exports = function createCrudService({ repository, entity, label, references = {}, duplicate, check }) {
  const action = entity.toUpperCase();

  async function getFrom(client, ctx, id, options) {
    const found = await repository.findById(client, ctx.user.instituteId, id, options);
    if (!found) throw notFound(label);
    return found;
  }

  async function verify(client, ctx, after, before) {
    for (const [field, reference] of Object.entries(references)) {
      if (after[field] !== undefined && after[field] !== before?.[field]) {
        await ensureReference(client, ctx, reference, field, after[field]);
      }
    }
    if (check) await check(client, ctx, after, before);
  }

  async function save(fn) {
    try {
      return await withTransaction(fn);
    } catch (err) {
      if (err.code !== '23505' || !duplicate) throw err;
      throw conflict('DUPLICATE', duplicate.message, [{ field: duplicate.field, message: 'Already exists' }]);
    }
  }

  return {
    list: (ctx, filters) => repository.list(pool, ctx.user.instituteId, filters),
    get: (ctx, id) => getFrom(pool, ctx, id),
    create: (ctx, input) => save(async (client) => {
      await verify(client, ctx, input);
      const id = await repository.create(client, ctx.user.instituteId, input);
      const created = await getFrom(client, ctx, id);
      await audit.record(client, ctx, {
        action: `${action}_CREATED`, entityType: entity, entityId: id, newValue: pick(created, repository.fields),
      });
      return created;
    }),
    update: (ctx, id, changes) => save(async (client) => {
      const before = await getFrom(client, ctx, id, { lock: true });
      await verify(client, ctx, { ...before, ...changes }, before);
      await repository.update(client, id, changes);
      const after = await getFrom(client, ctx, id);
      await audit.record(client, ctx, {
        action: `${action}_UPDATED`, entityType: entity, entityId: id,
        oldValue: pick(before, repository.fields), newValue: pick(after, repository.fields),
      });
      return after;
    }),
  };
};
module.exports.ensureReference = ensureReference;
