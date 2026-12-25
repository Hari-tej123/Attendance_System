const { pool, withTransaction } = require('../config/db');
const { ROLES, ADMIN_REQUIRED_PERMISSIONS } = require('../models/constants');
const roles = require('../repositories/roleRepository');
const audit = require('./auditService');
const { badRequest, conflict, notFound } = require('../utils/errors');

const list = async () => ({ roles: await roles.list(pool), permissions: await roles.listPermissions(pool) });

async function setPermissions(ctx, id, codes) {
  const wanted = [...new Set(codes)].sort();
  return withTransaction(async (client) => {
    await roles.lockById(client, id);
    const role = await roles.findById(client, id);
    if (!role) throw notFound('Role');
    const known = new Set((await roles.listPermissions(client)).map((p) => p.code));
    const unknown = wanted.filter((code) => !known.has(code));
    if (unknown.length) {
      throw badRequest('VALIDATION_ERROR', 'Unknown permission.',
        unknown.map((code) => ({ field: 'permissions', message: `Unknown permission ${code}` })));
    }
    if (role.code === ROLES.ADMIN && ADMIN_REQUIRED_PERMISSIONS.some((p) => !wanted.includes(p))) {
      throw conflict('ADMIN_PERMISSIONS', 'Administrators must keep the permissions to manage users and roles.');
    }
    await roles.replacePermissions(client, id, wanted);
    await audit.record(client, ctx, {
      action: 'ROLE_PERMISSIONS_CHANGED', entityType: 'role', entityId: id,
      oldValue: { permissions: role.permissions }, newValue: { permissions: wanted },
    });
    return roles.findById(client, id);
  });
}

module.exports = { list, setPermissions };
