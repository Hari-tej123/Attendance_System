const { execFileSync } = require('node:child_process');
const path = require('node:path');
const zlib = require('node:zlib');
const { Client } = require('pg');

// Records every route while the app is built, so a new route cannot be forgotten here.
const mockRoutes = new Map();
jest.mock('express', () => {
  const express = jest.requireActual('express');
  const Router = (...options) => {
    const router = express.Router(...options);
    const own = [];
    mockRoutes.set(router, own);
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const add = router[method].bind(router);
      router[method] = (at, ...handlers) => { own.push({ method, at }); return add(at, ...handlers); };
    }
    const use = router.use.bind(router);
    router.use = (...args) => {
      if (typeof args[0] === 'string') own.push({ at: args[0], child: args.at(-1) });
      return use(...args);
    };
    return router;
  };
  return Object.assign((...args) => express(...args), express, { Router });
});

const { pool, createApp, useDatabase, createUser, browser, loggedIn } = require('./helpers/app');
const { urlFor } = require('./helpers/databases');
const { assertUnpacksWithin } = require('../src/utils/zip');

useDatabase();
let app;
let routes;

const listRoutes = (router, prefix = '') => mockRoutes.get(router).flatMap(({ method, at, child }) => (child
  ? listRoutes(child, prefix + at) : [{ method: method === 'delete' ? 'del' : method, path: `${prefix}${at === '/' ? '' : at}`.replace(/:\w+/g, '1') }]));

beforeAll(async () => {
  app = createApp();
  routes = listRoutes([...mockRoutes.keys()].find((r) => mockRoutes.get(r).some((x) => x.at === '/health')));
  await createUser('admin@campusattend.example', ['ADMIN']);
  await createUser('student@campusattend.example', ['STUDENT']);
  await createUser('faculty@campusattend.example', ['FACULTY']);
});

const PUBLIC = ['get /health', 'get /auth/csrf', 'post /auth/login', 'post /auth/refresh', 'post /auth/logout'];
const key = (r) => `${r.method} ${r.path}`;
const bodyFor = (r) => (r.method === 'get' ? undefined : {});

test('every route except the login routes refuses a visitor who is not logged in', async () => {
  expect(routes.length).toBeGreaterThan(130);
  const visitor = await browser(app);
  const open = [];
  for (const r of routes) {
    const res = await visitor[r.method](r.path, bodyFor(r));
    if (res.status !== 401) open.push(key(r));
  }
  // Login answers 400 to an empty form, logout and csrf 200.
  expect(open.sort()).toEqual(PUBLIC.filter((r) => r !== 'post /auth/refresh').sort());
});

test('every route that changes data refuses a request without a CSRF token', async () => {
  const session = await loggedIn('admin@campusattend.example', app);
  for (const r of routes.filter((x) => x.method !== 'get')) {
    const res = await session.agent[r.method](`/api/v1${r.path}`).send({});
    expect([key(r), res.status, res.body.error.code]).toEqual([key(r), 403, 'CSRF_INVALID']);
  }
});

/** The routes a role gets past the permission check of. */
async function allowed(email) {
  const session = await loggedIn(email, app);
  const list = [];
  for (const r of routes.filter((x) => !x.path.startsWith('/auth/'))) {
    const { status } = await session[r.method](r.path, bodyFor(r));
    if (status !== 403) list.push(key(r));
  }
  return list;
}

test('students reach only their own endpoints', async () => {
  const other = (await allowed('student@campusattend.example')).filter((r) => !/ \/(students\/me|notifications)(\/|$)/.test(r));
  expect(other.sort()).toEqual(['get /health', 'post /attendance/qr-claims']);
});

test('faculty change only attendance, requests and their notifications', async () => {
  const changes = (await allowed('faculty@campusattend.example')).filter((r) => !r.startsWith('get '));
  expect(changes.filter((r) => !/ \/(attendance|attendance-requests|notifications)\//.test(r))).toEqual(['post /registrations/1/decision']);
});

test('hostile search text is treated as text', async () => {
  const admin = await loggedIn('admin@campusattend.example', app);
  const paths = ['/users', '/departments', '/courses', '/students', '/faculty', '/course-offerings', '/registrations', '/attendance-requests', '/external-courses'];
  for (const at of paths) {
    for (const q of ["' OR 1=1 --", "'; DROP TABLE users; --", '%_\\', '<script>alert(1)</script>', '\u0000']) {
      const res = await admin.get(`${at}?q=${encodeURIComponent(q)}`);
      expect([at, q, res.status < 500]).toEqual([at, q, true]);
      if (res.status === 200) expect(res.body.data).toEqual([]);
    }
  }
  expect((await pool.query('SELECT count(*) AS n FROM users')).rows[0].n).toBe(3);
});

test('pages carry the security headers', async () => {
  const res = await (await browser(app)).agent.get('/');
  expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  expect(res.headers['content-security-policy']).not.toContain('unsafe');
  expect(res.headers).toMatchObject({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
  expect(res.headers).not.toHaveProperty('x-powered-by');
});

/** A ZIP file with one part. */
function zipOf(content) {
  const packed = zlib.deflateRawSync(content);
  const local = Buffer.alloc(31);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(1, 26);
  const entry = Buffer.alloc(47);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(packed.length, 20);
  entry.writeUInt32LE(10, 24); // a false size
  entry.writeUInt16LE(1, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + packed.length, 16);
  return Buffer.concat([local, packed, entry, end]);
}

test('an Excel file that unpacks to a huge size is refused quickly', async () => {
  expect(() => assertUnpacksWithin(zipOf(Buffer.alloc(1000)), 1000)).not.toThrow();
  expect(() => assertUnpacksWithin(zipOf(Buffer.alloc(1001)), 1000)).toThrow();
  const admin = await loggedIn('admin@campusattend.example', app);
  const bomb = zipOf(Buffer.alloc(200 * 1024 * 1024));
  expect(bomb.length).toBeLessThan(2 * 1024 * 1024);
  const res = await admin.post('/students/import').attach('file', bomb, 'students.xlsx');
  expect([res.status, res.body.error.code]).toEqual([400, 'UNREADABLE_FILE']);
});

test('the production database role can use the data but not rewrite history or change tables', async () => {
  const { rows: [{ db }] } = await pool.query('SELECT current_database() AS db');
  const env = { ...process.env, DATABASE_URL: urlFor(db), APP_DB_PASSWORD: "test'role-password" };
  for (let i = 0; i < 2; i += 1) execFileSync(process.execPath, [path.join(__dirname, '../scripts/migrate.js')], { env });
  const url = new URL(urlFor(db));
  url.username = 'campus_app';
  url.password = encodeURIComponent("test'role-password");
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    const { rows: [{ id }] } = await client.query("INSERT INTO audit_logs (institute_id, action, entity_type) VALUES (1, 'TEST', 'test') RETURNING id");
    expect(id).toBeTruthy();
    expect((await client.query("UPDATE users SET full_name = 'Ritika Bansal' WHERE email = 'student@campusattend.example'")).rowCount).toBe(1);
    for (const sql of ["UPDATE audit_logs SET action = 'X'", 'DELETE FROM audit_logs', 'TRUNCATE audit_logs', 'DELETE FROM attendance_request_history',
      'DELETE FROM attendance_records', 'ALTER TABLE audit_logs DISABLE TRIGGER ALL', 'DROP TABLE users', 'CREATE TABLE x (id int)', 'DELETE FROM schema_migrations']) {
      await expect(client.query(sql)).rejects.toMatchObject({ code: '42501' });
    }
  } finally {
    await client.end();
  }
});
