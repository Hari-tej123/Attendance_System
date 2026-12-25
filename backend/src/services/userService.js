const { pool, withTransaction } = require('../config/db');
const { ROLES, USER_STATUS } = require('../models/constants');
const users = require('../repositories/userRepository');
const roleRepository = require('../repositories/roleRepository');
const refreshTokens = require('../repositories/refreshTokenRepository');
const audit = require('./auditService');
const passwords = require('./passwordService');
const { conflict, notFound } = require('../utils/errors');
const { temporaryPassword } = require('../utils/tokens');

const list = (ctx, filters) => users.list(pool, ctx.user.instituteId, filters);

async function getUser(client, ctx, id, options) {
  const user = await users.findById(client, ctx.user.instituteId, id, options);
  if (!user) throw notFound('User');
  return user;
}

const get = (ctx, id) => getUser(pool, ctx, id);

async function ensureEmailFree(client, email, exceptId) {
  if (await users.emailExists(client, email, exceptId)) {
    throw conflict('EMAIL_TAKEN', 'Another account uses this email address.',
      [{ field: 'email', message: 'Already in use' }]);
  }
}

/** Call after a change, holding the lock on the ADMIN role taken before it. */
async function ensureAdminRemains(client, ctx) {
  if (await roleRepository.countActiveUsers(client, ctx.user.instituteId, ROLES.ADMIN) === 0) {
    throw conflict('LAST_ADMIN', 'At least one active administrator is required.');
  }
}

/** The temporary password is returned once, to hand to the user, and is not stored or logged. */
async function create(ctx, { email, fullName, roles }) {
  const password = temporaryPassword();
  const passwordHash = await passwords.hash(password);
  return withTransaction(async (client) => {
    await ensureEmailFree(client, email);
    const id = await users.create(client, {
      instituteId: ctx.user.instituteId, email, fullName, passwordHash, mustChangePassword: true,
    });
    await users.replaceRoles(client, id, roles, ctx.user.id);
    await audit.record(client, ctx, {
      action: 'USER_CREATED', entityType: 'user', entityId: id, newValue: { email, fullName, roles },
    });
    return { user: await getUser(client, ctx, id), temporaryPassword: password };
  });
}

async function update(ctx, id, changes) {
  return withTransaction(async (client) => {
    const before = await getUser(client, ctx, id, { lock: true });
    const after = { email: before.email, fullName: before.fullName, ...changes };
    if (after.email !== before.email) await ensureEmailFree(client, after.email, id);
    await users.updateProfile(client, id, after);
    await audit.record(client, ctx, {
      action: 'USER_UPDATED', entityType: 'user', entityId: id,
      oldValue: { email: before.email, fullName: before.fullName }, newValue: after,
    });
    return getUser(client, ctx, id);
  });
}

async function setStatus(ctx, id, status) {
  if (id === ctx.user.id) throw conflict('OWN_ACCOUNT', 'You cannot change the status of your own account.');
  return withTransaction(async (client) => {
    await roleRepository.lockByCode(client, ROLES.ADMIN);
    const before = await getUser(client, ctx, id, { lock: true });
    if (before.status === status) return before;
    await users.updateStatus(client, id, status);
    if (status === USER_STATUS.INACTIVE) await refreshTokens.revokeAllForUser(client, id);
    await ensureAdminRemains(client, ctx);
    await audit.record(client, ctx, {
      action: status === USER_STATUS.ACTIVE ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'user', entityId: id, oldValue: { status: before.status }, newValue: { status },
    });
    return getUser(client, ctx, id);
  });
}

async function setRoles(ctx, id, roles) {
  if (id === ctx.user.id && !roles.includes(ROLES.ADMIN)) {
    throw conflict('OWN_ACCOUNT', 'You cannot remove your own administrator role.');
  }
  return withTransaction(async (client) => {
    await roleRepository.lockByCode(client, ROLES.ADMIN);
    const before = await getUser(client, ctx, id, { lock: true });
    await users.replaceRoles(client, id, roles, ctx.user.id);
    await ensureAdminRemains(client, ctx);
    const after = await getUser(client, ctx, id);
    await audit.record(client, ctx, {
      action: 'USER_ROLES_CHANGED', entityType: 'user', entityId: id,
      oldValue: { roles: before.roles }, newValue: { roles: after.roles },
    });
    return after;
  });
}

async function resetPassword(ctx, id) {
  if (id === ctx.user.id) throw conflict('OWN_ACCOUNT', 'Use "Change password" for your own account.');
  const password = temporaryPassword();
  const passwordHash = await passwords.hash(password);
  return withTransaction(async (client) => {
    await getUser(client, ctx, id, { lock: true });
    await users.updatePassword(client, id, passwordHash, true);
    await refreshTokens.revokeAllForUser(client, id);
    await audit.record(client, ctx, { action: 'USER_PASSWORD_RESET', entityType: 'user', entityId: id });
    return { temporaryPassword: password };
  });
}

module.exports = { list, get, create, update, setStatus, setRoles, resetPassword };
