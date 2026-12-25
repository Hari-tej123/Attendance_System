const request = require('supertest');
const createApp = require('../../src/app');
const { pool } = require('../../src/config/db');
const passwords = require('../../src/services/passwordService');
const users = require('../../src/repositories/userRepository');
const { nameOf } = require('./names');
const { TEMPLATE, recreate } = require('./databases');

let created = 0;
const PASSWORD = 'correct-horse-9';

/** Gives the calling test file a clean, migrated database. */
function useDatabase() {
  beforeAll(() => recreate(`campus_test_w${process.env.JEST_WORKER_ID}`, TEMPLATE));
  afterAll(() => pool.end());
}

async function createUser(email, roles, { status = 'ACTIVE', mustChangePassword = false } = {}) {
  const passwordHash = await passwords.hash(PASSWORD);
  const id = await users.create(pool, { instituteId: 1, email, fullName: nameOf(created++), passwordHash, mustChangePassword });
  await users.replaceRoles(pool, id, roles, null);
  if (status !== 'ACTIVE') await users.updateStatus(pool, id, status);
  return id;
}

/** A browser: keeps cookies and sends the CSRF token. */
async function browser(app = createApp()) {
  const agent = request.agent(app);
  const { body } = await agent.get('/api/v1/auth/csrf').expect(200);
  const call = (method) => (path, data) => {
    const req = agent[method](`/api/v1${path}`).set('X-CSRF-Token', body.data.csrfToken);
    return data === undefined ? req : req.send(data);
  };
  return {
    agent, get: call('get'), post: call('post'), patch: call('patch'), put: call('put'), del: call('delete'),
    login: (email, password = PASSWORD) => call('post')('/auth/login', { email, password }),
  };
}

async function loggedIn(email, app, password = PASSWORD) {
  const session = await browser(app);
  await session.login(email, password).expect(200);
  return session;
}

const cookieValue = (res, name) =>
  (res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${name}=`))?.split(';')[0].slice(name.length + 1);

const auditRows = async (action) => (await pool.query(
  'SELECT * FROM audit_logs WHERE action = $1 ORDER BY id', [action])).rows;

module.exports = { PASSWORD, pool, createApp, useDatabase, createUser, browser, loggedIn, cookieValue, auditRows };
