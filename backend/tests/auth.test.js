const jwt = require('jsonwebtoken');
const request = require('supertest');
const { PASSWORD, pool, createApp, useDatabase, createUser, browser, loggedIn, cookieValue, auditRows } = require('./helpers/app');

useDatabase();
beforeAll(async () => {
  await createUser('student@campusattend.example', ['STUDENT']);
  await createUser('faculty@campusattend.example', ['FACULTY']);
  await createUser('hod@campusattend.example', ['FACULTY', 'HOD']);
  await createUser('admin@campusattend.example', ['ADMIN']);
  await createUser('inactive@campusattend.example', ['STUDENT'], { status: 'INACTIVE' });
});

const withCookies = (app, cookies, csrf) => (method, path) => {
  const req = request(app)[method](`/api/v1${path}`).set('Cookie', cookies);
  return csrf ? req.set('X-CSRF-Token', csrf) : req;
};

describe('login', () => {
  test.each([
    ['student', ['STUDENT']], ['faculty', ['FACULTY']], ['hod', ['FACULTY', 'HOD']], ['admin', ['ADMIN']],
  ])('%s logs in and is identified by role', async (name, roles) => {
    const session = await browser();
    const res = await session.login(`${name}@campusattend.example`).expect(200);
    expect(res.body).toMatchObject({ success: true, error: null, data: { email: `${name}@campusattend.example`, roles } });
    expect(JSON.stringify(res.body)).not.toMatch(/password_?hash|token/i);
    const me = await session.get('/auth/me').expect(200);
    expect(me.body.data.roles).toEqual(roles);
  });

  test('email is not case sensitive', async () => {
    await (await browser()).login('  Student@CampusAttend.Example ').expect(200);
  });

  test('cookies are httpOnly and SameSite', async () => {
    const res = await (await browser()).login('student@campusattend.example');
    const cookies = res.headers['set-cookie'].filter((c) => /^ca_(access|refresh)=/.test(c));
    expect(cookies).toHaveLength(2);
    for (const cookie of cookies) expect(cookie).toMatch(/HttpOnly.*SameSite=Strict/i);
  });

  test('a wrong password and an unknown email give the same answer', async () => {
    const wrong = await (await browser()).login('student@campusattend.example', 'nope').expect(401);
    const unknown = await (await browser()).login('nobody@campusattend.example', 'nope').expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await auditRows('LOGIN_FAILED')).length).toBeGreaterThan(0);
  });

  test('an inactive account cannot log in', async () => {
    const res = await (await browser()).login('inactive@campusattend.example').expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_INACTIVE');
    expect(cookieValue(res, 'ca_access')).toBeUndefined();
    // Without the right password, nothing reveals that the account exists.
    const guess = await (await browser()).login('inactive@campusattend.example', 'nope').expect(401);
    expect(guess.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  test('passwords and refresh tokens are stored only as hashes', async () => {
    const res = await (await browser()).login('student@campusattend.example');
    const { rows } = await pool.query('SELECT password_hash FROM users');
    for (const row of rows) expect(row.password_hash).toMatch(/^\$2[aby]\$/);
    const stored = await pool.query('SELECT token_hash FROM refresh_tokens');
    expect(stored.rows.map((r) => r.token_hash)).not.toContain(cookieValue(res, 'ca_refresh'));
  });

  test('repeated failures are limited per account, not for everyone', async () => {
    const app = createApp();
    const session = await browser(app);
    for (let i = 0; i < 5; i += 1) await session.login('student@campusattend.example', 'nope').expect(401);
    const blocked = await session.login('student@campusattend.example').expect(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    await (await browser(app)).login('faculty@campusattend.example').expect(200);
  });
});

describe('protected APIs', () => {
  test.each(['/auth/me', '/users', '/departments', '/roles', '/audit-logs', '/anything'])('%s needs a login', async (path) => {
    const res = await request(createApp()).get(`/api/v1${path}`).expect(401);
    expect(res.body).toMatchObject({ success: false, data: null, error: { code: 'UNAUTHENTICATED' } });
  });

  test('forged, unsigned and expired access tokens are refused', async () => {
    const session = await browser();
    const token = cookieValue(await session.login('admin@campusattend.example'), 'ca_access');
    const { sub, sid } = jwt.decode(token);
    const options = { subject: sub, issuer: 'campusattend' };
    const bad = [
      jwt.sign({ sid }, 'another-secret-another-secret-another', { ...options, expiresIn: 60 }),
      jwt.sign({ sid }, null, { ...options, algorithm: 'none', expiresIn: 60 }),
      jwt.sign({ sid }, process.env.JWT_SECRET, { ...options, expiresIn: -1 }),
      'rubbish',
    ];
    const app = createApp();
    await withCookies(app, `ca_access=${token}`)('get', '/users').expect(200);
    for (const forged of bad) await withCookies(app, `ca_access=${forged}`)('get', '/users').expect(401);
  });
});

describe('CSRF', () => {
  test('a change needs the matching token', async () => {
    const app = createApp();
    const body = { email: 'student@campusattend.example', password: PASSWORD };
    const missing = await request(app).post('/api/v1/auth/login').send(body).expect(403);
    expect(missing.body.error.code).toBe('CSRF_INVALID');
    await request(app).post('/api/v1/auth/login').set('Cookie', 'ca_csrf=a.b').set('X-CSRF-Token', 'a.b').send(body).expect(403);
    const session = await browser(app);
    await session.agent.post('/api/v1/auth/login').send(body).expect(403);
    await session.post('/auth/login', body).set('Sec-Fetch-Site', 'cross-site').expect(403);
    await session.post('/auth/login', body).expect(200);
  });
});

describe('refresh and logout', () => {
  async function start() {
    const app = createApp();
    const session = await browser(app);
    const csrfRes = await session.agent.get('/api/v1/auth/csrf');
    const csrf = csrfRes.body.data.csrfToken;
    const login = await session.login('student@campusattend.example').expect(200);
    const refreshWith = (token) => withCookies(app, `ca_csrf=${csrf}; ca_refresh=${token}`, csrf)('post', '/auth/refresh');
    return { app, session, refreshWith, access: cookieValue(login, 'ca_access'), token: cookieValue(login, 'ca_refresh') };
  }

  test('refresh replaces the token', async () => {
    const { session, token } = await start();
    const res = await session.post('/auth/refresh').expect(200);
    expect(cookieValue(res, 'ca_refresh')).not.toBe(token);
    await session.get('/auth/me').expect(200);
  });

  test('two tabs refreshing together: one wins, the session survives', async () => {
    const { token, refreshWith } = await start();
    const results = await Promise.all([refreshWith(token), refreshWith(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results.find((r) => r.status === 200);
    await refreshWith(cookieValue(winner, 'ca_refresh')).expect(200);
  });

  test('reusing an old token later ends the whole session', async () => {
    const { app, token, refreshWith } = await start();
    const next = await refreshWith(token).expect(200);
    await pool.query(`UPDATE refresh_tokens SET rotated_at = rotated_at - interval '1 minute' WHERE rotated_at IS NOT NULL`);
    await refreshWith(token).expect(401);
    await refreshWith(cookieValue(next, 'ca_refresh')).expect(401);
    await withCookies(app, `ca_access=${cookieValue(next, 'ca_access')}`)('get', '/auth/me').expect(401);
    expect(await auditRows('REFRESH_TOKEN_REUSED')).toHaveLength(1);
  });

  test('an expired session cannot be refreshed', async () => {
    const { token, refreshWith } = await start();
    await pool.query('UPDATE refresh_tokens SET expires_at = now()');
    await refreshWith(token).expect(401);
  });

  test('logout ends the session on the server, not only in the browser', async () => {
    const { app, session, access, token, refreshWith } = await start();
    await session.post('/auth/logout').expect(200);
    await session.get('/auth/me').expect(401);
    await withCookies(app, `ca_access=${access}`)('get', '/auth/me').expect(401);
    await refreshWith(token).expect(401);
  });
});

describe('forced password change', () => {
  test('nothing else works until the password is changed', async () => {
    await createUser('new@campusattend.example', ['ADMIN'], { mustChangePassword: true });
    const session = await browser();
    const other = await browser();
    expect((await session.login('new@campusattend.example').expect(200)).body.data.mustChangePassword).toBe(true);
    await other.login('new@campusattend.example').expect(200);
    expect((await session.get('/users').expect(403)).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const change = (currentPassword, newPassword) => session.post('/auth/change-password', { currentPassword, newPassword });
    await change('wrong', 'a-brand-new-one').expect(400);
    await change(PASSWORD, 'short').expect(400);
    await change(PASSWORD, PASSWORD).expect(400);
    await change(PASSWORD, 'é'.repeat(37)).expect(400); // 74 bytes: bcrypt would cut it
    expect((await change(PASSWORD, 'a-brand-new-one').expect(200)).body.data.mustChangePassword).toBe(false);

    await session.get('/users').expect(200);
    await other.get('/auth/me').expect(401); // other devices are logged out
    await (await browser()).login('new@campusattend.example').expect(401);
    await (await browser()).login('new@campusattend.example', 'a-brand-new-one').expect(200);
  });
});

test('role changes apply to the next request', async () => {
  const id = await createUser('mover@campusattend.example', ['STUDENT']);
  const session = await loggedIn('mover@campusattend.example');
  await session.get('/departments').expect(403);
  await pool.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'FACULTY'`, [id]);
  await session.get('/departments').expect(200);
});
