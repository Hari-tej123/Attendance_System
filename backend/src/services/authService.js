const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { pool, withTransaction } = require('../config/db');
const { USER_STATUS } = require('../models/constants');
const users = require('../repositories/userRepository');
const refreshTokens = require('../repositories/refreshTokenRepository');
const audit = require('./auditService');
const passwords = require('./passwordService');
const { AppError, badRequest, conflict, forbidden, unauthenticated } = require('../utils/errors');
const { randomToken, sha256 } = require('../utils/tokens');

const JWT_OPTIONS = { algorithm: 'HS256', issuer: 'campusattend' };

const signAccessToken = (userId, familyId) => jwt.sign({ sid: familyId }, config.jwtSecret,
  { ...JWT_OPTIONS, subject: String(userId), expiresIn: Math.floor(config.accessTokenTtlMs / 1000) });

/** Adds a refresh token to a login ("family"). The login's end date never moves. */
async function issueTokens(client, userId, familyId, expiresAt) {
  const refreshToken = randomToken();
  await refreshTokens.create(client, { userId, familyId, tokenHash: sha256(refreshToken), expiresAt });
  return { accessToken: signAccessToken(userId, familyId), refreshToken, expiresAt };
}

const startSession = (client, userId) =>
  issueTokens(client, userId, crypto.randomUUID(), new Date(Date.now() + config.sessionTtlMs));

async function login({ email, password }, ctx) {
  const user = await users.findCredentialsByEmail(pool, email);
  const valid = user ? await passwords.matches(password, user.passwordHash) : await passwords.wasteTime(password);
  if (!valid || user.status !== USER_STATUS.ACTIVE) {
    if (user) {
      await audit.record(pool, ctx, {
        action: 'LOGIN_FAILED', entityType: 'user', entityId: user.id, instituteId: user.instituteId,
        newValue: { cause: valid ? 'inactive account' : 'wrong password' },
      });
    }
    // Only someone who knows the password learns that the account is inactive.
    if (valid) throw forbidden('ACCOUNT_INACTIVE', 'This account is inactive. Contact the academic office.');
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  }
  return withTransaction(async (client) => {
    await refreshTokens.deleteExpiredForUser(client, user.id);
    await users.recordLogin(client, user.id);
    const session = await startSession(client, user.id);
    await audit.record(client, ctx, {
      action: 'LOGIN', entityType: 'user', entityId: user.id, instituteId: user.instituteId, actorId: user.id,
    });
    return session;
  });
}

async function refresh(token, ctx) {
  if (!token) throw unauthenticated();
  // The outcome is returned, not thrown, inside the transaction: throwing would undo a revocation.
  const outcome = await withTransaction(async (client) => {
    const current = await refreshTokens.lockByHash(client, sha256(token));
    if (!current || current.revokedAt || current.isExpired || current.userStatus !== USER_STATUS.ACTIVE) {
      return { ended: true };
    }
    if (current.rotatedAt) {
      if (current.justRotated) return { race: true };
      await refreshTokens.revokeFamily(client, current.familyId);
      await audit.record(client, ctx, {
        action: 'REFRESH_TOKEN_REUSED', entityType: 'user', entityId: current.userId, instituteId: current.instituteId,
      });
      return { ended: true };
    }
    await refreshTokens.markRotated(client, current.id);
    return { session: await issueTokens(client, current.userId, current.familyId, current.expiresAt) };
  });
  if (outcome.race) throw conflict('REFRESH_RACE', 'Another tab has just refreshed this session.');
  if (outcome.ended) throw unauthenticated('SESSION_ENDED', 'Your session has ended. Please log in again.');
  return outcome.session;
}

async function logout(token, ctx) {
  if (!token) return;
  await withTransaction(async (client) => {
    const current = await refreshTokens.lockByHash(client, sha256(token));
    if (!current || current.revokedAt) return;
    await refreshTokens.revokeFamily(client, current.familyId);
    await audit.record(client, ctx, {
      action: 'LOGOUT', entityType: 'user', entityId: current.userId,
      instituteId: current.instituteId, actorId: current.userId,
    });
  });
}

async function resolveAccessToken(token) {
  if (!token) throw unauthenticated();
  let claims;
  try {
    claims = jwt.verify(token, config.jwtSecret, { algorithms: [JWT_OPTIONS.algorithm], issuer: JWT_OPTIONS.issuer });
  } catch {
    throw unauthenticated();
  }
  const user = await users.findBySession(pool, claims.sub, claims.sid);
  if (!user || user.status !== USER_STATUS.ACTIVE) throw unauthenticated();
  return user;
}

/** Ends every session of the user and starts a fresh one for this browser. */
async function changePassword({ currentPassword, newPassword }, ctx) {
  const newHash = await passwords.hash(newPassword);
  return withTransaction(async (client) => {
    const { passwordHash } = await users.lockCredentials(client, ctx.user.id);
    if (!(await passwords.matches(currentPassword, passwordHash))) {
      throw badRequest('WRONG_PASSWORD', 'The current password is incorrect.',
        [{ field: 'currentPassword', message: 'Incorrect password' }]);
    }
    if (currentPassword === newPassword) {
      throw badRequest('VALIDATION_ERROR', 'Choose a different password.',
        [{ field: 'newPassword', message: 'Must differ from the current password' }]);
    }
    await users.updatePassword(client, ctx.user.id, newHash, false);
    await refreshTokens.revokeAllForUser(client, ctx.user.id);
    await audit.record(client, ctx, { action: 'PASSWORD_CHANGED', entityType: 'user', entityId: ctx.user.id });
    return startSession(client, ctx.user.id);
  });
}

module.exports = { login, refresh, logout, resolveAccessToken, changePassword };
