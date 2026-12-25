const { execFile } = require('node:child_process');
const path = require('node:path');
const { promisify } = require('node:util');
const request = require('supertest');
const { pool, createApp, useDatabase, browser, auditRows } = require('./helpers/app');

useDatabase();
const run = (script, args = [], env = {}) => promisify(execFile)(
  process.execPath, [path.join(__dirname, '../scripts', script), ...args], { env: { ...process.env, ...env } });

describe('responses', () => {
  test('health reports the database', async () => {
    const res = await request(createApp()).get('/api/v1/health').expect(200);
    expect(res.body).toEqual({ success: true, data: { status: 'ok' }, error: null, meta: null });
  });

  test('broken JSON, large bodies and unknown addresses use the same format', async () => {
    const session = await browser();
    const send = (body) => session.agent.post('/api/v1/auth/login').set('Content-Type', 'application/json').send(body);
    expect((await send('{"email":').expect(400)).body.error.code).toBe('INVALID_JSON');
    expect((await send(JSON.stringify({ email: 'x'.repeat(200000) })).expect(413)).body.error.code).toBe('TOO_LARGE');
    expect((await request(createApp()).get('/api/v2/x').expect(404)).body.success).toBe(false);
    expect((await request(createApp()).get('/nowhere').expect(404)).body.error.code).toBe('NOT_FOUND');
  });

  test('security headers are set and API answers are never cached', async () => {
    const page = await request(createApp()).get('/').expect(200);
    expect(page.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(page.headers['content-security-policy']).not.toMatch(/unsafe/);
    expect(page.headers['x-powered-by']).toBeUndefined();
    const api = await request(createApp()).get('/api/v1/health');
    expect(api.headers['cache-control']).toBe('no-store');
    await request(createApp()).get('/../backend/.env.example').expect(404);
  });
});

describe('schema', () => {
  test('reference data is in place', async () => {
    const count = async (table) => (await pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n;
    expect(await count('roles')).toBe(4);
    expect(await count('course_categories')).toBe(7);
    expect(await count('class_types')).toBe(4);
    const { rows } = await pool.query('SELECT status, treatment FROM attendance_policy_statuses ORDER BY status');
    expect(Object.fromEntries(rows.map((r) => [r.status, r.treatment]))).toEqual({
      PRESENT: 'ATTENDED', ON_DUTY: 'ATTENDED', ABSENT: 'NOT_ATTENDED', EXCUSED: 'EXCLUDED',
    });
  });

  test('migrating twice changes nothing', async () => {
    const { stdout } = await run('migrate.js');
    expect(stdout).toMatch(/up to date/);
  });
});

describe('command line', () => {
  test('create-admin makes an account that must change its password', async () => {
    const { stdout } = await run('create-admin.js', ['--email', 'Boss@nit.example', '--name', 'Boss']);
    const password = stdout.trim().split(': ').at(-1);
    const res = await (await browser()).login('boss@nit.example', password).expect(200);
    expect(res.body.data).toMatchObject({ roles: ['ADMIN'], mustChangePassword: true });
    expect((await auditRows('USER_CREATED')).at(-1).actor_id).toBeNull();
    await expect(run('create-admin.js', ['--email', 'boss@nit.example', '--name', 'Boss'])).rejects.toMatchObject({ code: 1 });
    await expect(run('create-admin.js')).rejects.toMatchObject({ code: 1 });
  });

  test('seed refuses production, then works once', async () => {
    await expect(run('seed.js', [], { NODE_ENV: 'production' })).rejects.toMatchObject({ code: 1, stderr: expect.stringMatching(/Refusing/) });
    expect((await pool.query('SELECT 1 FROM departments')).rowCount).toBe(0);
    await run('seed.js');
    expect((await run('seed.js')).stdout).toMatch(/already there/);
    const res = await (await browser()).login('hod.cse@nit.example', 'Campus-Demo-1').expect(200);
    expect(res.body.data.roles).toEqual(['FACULTY', 'HOD']);
    expect((await pool.query('SELECT 1 FROM hod_assignments')).rowCount).toBe(3);
  });

  test('production refuses a development secret', async () => {
    await expect(run('migrate.js', [], {
      NODE_ENV: 'production', JWT_SECRET: 'local-development-secret-do-not-use-in-production',
    })).rejects.toMatchObject({ code: 1 });
  });
});
