const { pool, withTransaction } = require('../config/db');
const departments = require('../repositories/departmentRepository');
const audit = require('./auditService');
const { conflict, notFound } = require('../utils/errors');

const auditable = ({ code, name, isActive }) => ({ code, name, isActive });

const list = (ctx, filters) => departments.list(pool, ctx.user.instituteId, filters);

async function getDepartment(client, ctx, id, options) {
  const department = await departments.findById(client, ctx.user.instituteId, id, options);
  if (!department) throw notFound('Department');
  return department;
}

const get = (ctx, id) => getDepartment(pool, ctx, id);

async function ensureCodeFree(client, ctx, code, exceptId) {
  if (await departments.codeExists(client, ctx.user.instituteId, code, exceptId)) {
    throw conflict('CODE_TAKEN', `Department code ${code} is already used.`,
      [{ field: 'code', message: 'Already in use' }]);
  }
}

async function create(ctx, input) {
  return withTransaction(async (client) => {
    await ensureCodeFree(client, ctx, input.code);
    const department = await departments.create(client, ctx.user.instituteId, input);
    await audit.record(client, ctx, {
      action: 'DEPARTMENT_CREATED', entityType: 'department', entityId: department.id, newValue: auditable(department),
    });
    return department;
  });
}

async function update(ctx, id, changes) {
  return withTransaction(async (client) => {
    const before = await getDepartment(client, ctx, id, { lock: true });
    const wanted = { ...auditable(before), ...changes };
    if (wanted.code !== before.code) await ensureCodeFree(client, ctx, wanted.code, id);
    const after = await departments.update(client, id, wanted);
    await audit.record(client, ctx, {
      action: 'DEPARTMENT_UPDATED', entityType: 'department', entityId: id,
      oldValue: auditable(before), newValue: auditable(after),
    });
    return after;
  });
}

module.exports = { list, get, create, update };
