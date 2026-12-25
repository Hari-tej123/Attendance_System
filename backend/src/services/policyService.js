const { pool, withTransaction } = require('../config/db');
const policies = require('../repositories/policyRepository');
const audit = require('./auditService');
const { badRequest, conflict, notFound } = require('../utils/errors');

const FIELDS = ['name', 'isDefault', 'isActive', 'requiredPercent', 'warningPercent', 'defaultMark', 'backdateLimitDays', 'lockAfterHours',
  'minClassesForAlert', 'correctionWindowDays', 'escalateAfterDays', 'allowDocuments', 'qrTtlSeconds', 'statuses'];
const pick = (policy) => Object.fromEntries(FIELDS.map((f) => [f, policy[f]]));
// PRESENT and ABSENT always count as attended and not attended.
const FIXED = [
  { status: 'PRESENT', treatment: 'ATTENDED', isEnabled: true },
  { status: 'ABSENT', treatment: 'NOT_ATTENDED', isEnabled: true },
];
const DEFAULTS = [
  { status: 'ON_DUTY', treatment: 'ATTENDED', isEnabled: true },
  { status: 'EXCUSED', treatment: 'EXCLUDED', isEnabled: true },
];

const list = (ctx) => policies.list(pool, ctx.user.instituteId);

async function get(ctx, id, client = pool, options = undefined) {
  const policy = await policies.findById(client, ctx.user.instituteId, id, options);
  if (!policy) throw notFound('Attendance policy');
  return policy;
}

function verify(policy) {
  if (policy.warningPercent < policy.requiredPercent) {
    throw badRequest('VALIDATION_ERROR', 'The warning level cannot be below the required attendance.',
      [{ field: 'warningPercent', message: `${policy.requiredPercent} or more` }]);
  }
  if (policy.isDefault && !policy.isActive) throw conflict('DEFAULT_POLICY', 'The default policy must stay active.');
}

async function save(fn) {
  try {
    return await withTransaction(fn);
  } catch (err) {
    if (err.code !== '23505') throw err;
    throw conflict('DUPLICATE', 'A policy with this name already exists.', [{ field: 'name', message: 'Already exists' }]);
  }
}

const merge = (current, changes = []) => current.map((s) => changes.find((c) => c.status === s.status) ?? s);

async function create(ctx, { statuses, isDefault, ...input }) {
  return save(async (client) => {
    verify({ requiredPercent: 75, warningPercent: 80, ...input });
    const id = await policies.create(client, ctx.user.instituteId, input);
    await policies.saveStatuses(client, id, [...FIXED, ...merge(DEFAULTS, statuses)]);
    if (isDefault) await policies.makeDefault(client, ctx.user.instituteId, id);
    const created = await get(ctx, id, client);
    await audit.record(client, ctx, { action: 'POLICY_CREATED', entityType: 'attendance_policy', entityId: id, newValue: pick(created) });
    return created;
  });
}

/** Percentages are always calculated, so an edit applies at once to every open semester. */
async function update(ctx, id, { statuses, isDefault, ...changes }) {
  return save(async (client) => {
    const before = await get(ctx, id, client, { lock: true });
    if (isDefault === false && before.isDefault) throw conflict('DEFAULT_POLICY', 'Make another policy the default instead.');
    verify({ ...before, ...changes, isDefault: isDefault ?? before.isDefault });
    const merged = merge(before.statuses, statuses);
    const recalculates = ['requiredPercent', 'warningPercent'].some((f) => changes[f] !== undefined && changes[f] !== before[f])
      || merged.some((s, i) => s.treatment !== before.statuses[i].treatment);
    if (recalculates && await policies.usedInClosedSemester(client, id)) {
      throw conflict('POLICY_IN_USE', 'A closed semester uses this policy, so its calculation cannot change. Create a new policy instead.');
    }
    await policies.update(client, id, changes);
    await policies.saveStatuses(client, id, merged);
    if (isDefault && !before.isDefault) await policies.makeDefault(client, ctx.user.instituteId, id);
    const after = await get(ctx, id, client);
    await audit.record(client, ctx, {
      action: 'POLICY_UPDATED', entityType: 'attendance_policy', entityId: id, oldValue: pick(before), newValue: pick(after),
    });
    return after;
  });
}

module.exports = { list, get: (ctx, id) => get(ctx, id), create, update };
