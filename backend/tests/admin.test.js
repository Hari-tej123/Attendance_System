const { pool, createApp, useDatabase, createUser, browser, loggedIn, auditRows } = require('./helpers/app');

useDatabase();
let app;
let admin;
let adminId;
beforeAll(async () => {
  app = createApp();
  adminId = await createUser('admin@campusattend.example', ['ADMIN']);
  await createUser('faculty@campusattend.example', ['FACULTY']);
  await createUser('student@campusattend.example', ['STUDENT']);
  await createUser('hod@campusattend.example', ['FACULTY', 'HOD']);
  admin = await loggedIn('admin@campusattend.example', app);
});

describe('authorisation by role', () => {
  const cases = ['student', 'faculty', 'hod'].flatMap((who) => [
    [who, 'get', '/users'], [who, 'post', '/users'], [who, 'patch', '/users/1/status'], [who, 'put', '/users/1/roles'],
    [who, 'post', '/users/1/reset-password'], [who, 'post', '/departments'], [who, 'patch', '/departments/1'],
    [who, 'get', '/roles'], [who, 'patch', '/roles/1/permissions'], [who, 'get', '/audit-logs'],
  ]);
  const sessions = {};
  beforeAll(async () => {
    for (const who of ['student', 'faculty', 'hod']) sessions[who] = await loggedIn(`${who}@campusattend.example`, app);
  });
  test.each(cases)('%s cannot %s %s', async (who, method, path) => {
    const res = await sessions[who][method](path).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
  test('faculty and HODs can view departments; students cannot', async () => {
    await sessions.faculty.get('/departments').expect(200);
    await sessions.hod.get('/departments').expect(200);
    await sessions.student.get('/departments').expect(403);
  });
});

describe('departments', () => {
  test('create, update and deactivate, each audited with old and new values', async () => {
    const created = await admin.post('/departments', { code: ' cse ', name: 'Computer Science' }).expect(201);
    const { id } = created.body.data;
    expect(created.body.data).toMatchObject({ code: 'CSE', name: 'Computer Science', isActive: true });
    await admin.patch(`/departments/${id}`, { name: 'Computer Science and Engineering' }).expect(200);
    await admin.patch(`/departments/${id}`, { isActive: false }).expect(200);
    expect((await admin.get(`/departments/${id}`)).body.data).toMatchObject({ name: 'Computer Science and Engineering', isActive: false });
    expect((await admin.get('/departments?active=true')).body.data).toEqual([]);

    const [log] = await auditRows('DEPARTMENT_UPDATED');
    expect(log).toMatchObject({
      actor_id: adminId, entity_id: id,
      old_value: { name: 'Computer Science' }, new_value: { name: 'Computer Science and Engineering' },
    });
  });

  test('bad input is explained field by field', async () => {
    const res = await admin.post('/departments', { code: '', extra: 1 }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toEqual(expect.arrayContaining(['code', 'name']));
    await admin.patch('/departments/1', {}).expect(400);
    await admin.patch('/departments/abc', { name: 'x' }).expect(400);
    await admin.patch('/departments/999999', { name: 'x' }).expect(404);
  });

  test('codes are unique, even when created at the same moment', async () => {
    const results = await Promise.all([1, 2].map(() => admin.post('/departments', { code: 'ECE', name: 'Electronics' })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const other = await admin.post('/departments', { code: 'ME', name: 'Mechanical' }).expect(201);
    const clash = await admin.patch(`/departments/${other.body.data.id}`, { code: 'ece' }).expect(409);
    expect(clash.body.error).toMatchObject({ code: 'CODE_TAKEN', details: [{ field: 'code' }] });
  });
});

describe('user accounts', () => {
  test('a new account gets a one-time password that must be changed', async () => {
    const res = await admin.post('/users', { email: 'Asha@campusattend.example', fullName: 'Asha Vaidya' }).expect(201);
    const { user, temporaryPassword } = res.body.data;
    expect(user).toMatchObject({ email: 'asha@campusattend.example', roles: ['ADMIN'], mustChangePassword: true });
    const login = await (await browser(app)).login('asha@campusattend.example', temporaryPassword).expect(200);
    expect(login.body.data.mustChangePassword).toBe(true);
    const logs = await pool.query('SELECT old_value, new_value FROM audit_logs');
    expect(JSON.stringify(logs.rows)).not.toContain(temporaryPassword);
    const again = await admin.post('/users', { email: 'asha@campusattend.example', fullName: 'Asha Tiwari' }).expect(409);
    expect(again.body.error.code).toBe('EMAIL_TAKEN');
    await admin.post('/users', { email: 'x', fullName: '' }).expect(400);
  });

  test('deactivating logs the user out at once; activating lets them back in', async () => {
    const id = await createUser('leaver@campusattend.example', ['FACULTY']);
    const leaver = await loggedIn('leaver@campusattend.example', app);
    await leaver.get('/departments').expect(200);
    await admin.patch(`/users/${id}/status`, { status: 'INACTIVE' }).expect(200);
    await leaver.get('/departments').expect(401);
    await leaver.post('/auth/refresh').expect(401);
    await (await browser(app)).login('leaver@campusattend.example').expect(403);
    await admin.patch(`/users/${id}/status`, { status: 'ACTIVE' }).expect(200);
    await (await browser(app)).login('leaver@campusattend.example').expect(200);
  });

  test('resetting a password ends old sessions and replaces the password', async () => {
    const id = await createUser('forgot@campusattend.example', ['STUDENT']);
    const old = await loggedIn('forgot@campusattend.example', app);
    const res = await admin.post(`/users/${id}/reset-password`).expect(200);
    await old.get('/auth/me').expect(401);
    await (await browser(app)).login('forgot@campusattend.example').expect(401);
    await (await browser(app)).login('forgot@campusattend.example', res.body.data.temporaryPassword).expect(200);
  });

  test('profile and role changes are saved and audited', async () => {
    const id = await createUser('ravi@campusattend.example', ['ADMIN']);
    await pool.query(`INSERT INTO departments (institute_id, code, name) VALUES (1, 'TMP', 'Temporary') ON CONFLICT DO NOTHING`);
    // Roles that need a profile are refused without one, and HOD comes only from an assignment.
    for (const roles of [['ADMIN', 'FACULTY'], ['ADMIN', 'STUDENT'], ['ADMIN', 'HOD']]) {
      await admin.put(`/users/${id}/roles`, { roles }).expect(409);
    }
    await pool.query(`INSERT INTO faculty (user_id, institute_id, faculty_code, department_id, designation)
                      SELECT $1, 1, 'F900', id, 'Professor' FROM departments WHERE code = 'TMP'`, [id]);
    await admin.patch(`/users/${id}`, { fullName: 'Ravi Kothari' }).expect(200);
    const res = await admin.put(`/users/${id}/roles`, { roles: ['FACULTY', 'ADMIN'] }).expect(200);
    expect(res.body.data).toMatchObject({ fullName: 'Ravi Kothari', roles: ['FACULTY', 'ADMIN'] });
    expect((await auditRows('USER_ROLES_CHANGED')).at(-1)).toMatchObject({
      old_value: { roles: ['ADMIN'] }, new_value: { roles: ['FACULTY', 'ADMIN'] },
    });
    await admin.patch(`/users/${id}`, { email: 'admin@campusattend.example' }).expect(409);
  });

  test('admins cannot lock themselves out', async () => {
    await admin.patch(`/users/${adminId}/status`, { status: 'INACTIVE' }).expect(409);
    await admin.put(`/users/${adminId}/roles`, { roles: ['FACULTY'] }).expect(409);
    await admin.post(`/users/${adminId}/reset-password`).expect(409);
  });

  test('two admins deactivating each other leave one active', async () => {
    const secondId = await createUser('admin2@campusattend.example', ['ADMIN']);
    const second = await loggedIn('admin2@campusattend.example', app);
    await pool.query(`UPDATE users SET status = 'INACTIVE' WHERE email NOT LIKE 'admin%'
                      AND id IN (SELECT user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.code = 'ADMIN')`);
    const results = await Promise.all([
      admin.patch(`/users/${secondId}/status`, { status: 'INACTIVE' }),
      second.patch(`/users/${adminId}/status`, { status: 'INACTIVE' }),
    ]);
    const { rows } = await pool.query(
      `SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
       WHERE r.code = 'ADMIN' AND u.status = 'ACTIVE'`);
    expect(rows).toHaveLength(1);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    await pool.query(`UPDATE users SET status = 'ACTIVE' WHERE id = $1`, [adminId]);
    admin = await loggedIn('admin@campusattend.example', app);
  });

  test('list is paged, filtered and searched literally', async () => {
    const page = await admin.get('/users?pageSize=2&page=2').expect(200);
    expect(page.body.data).toHaveLength(2);
    expect(page.body.meta).toMatchObject({ page: 2, pageSize: 2 });
    expect(page.body.meta.total).toBeGreaterThan(4);
    expect((await admin.get('/users?role=HOD&q=hod@')).body.data.map((u) => u.email)).toEqual(['hod@campusattend.example']);
    expect((await admin.get('/users?q=%25')).body.data).toEqual([]);
    expect((await admin.get(`/users?q=${encodeURIComponent("' OR 1=1 --")}`).expect(200)).body.data).toEqual([]);
    await admin.get('/users?pageSize=1000').expect(400);
  });
});

describe('roles', () => {
  test('changing a role changes access, and admins keep what they need', async () => {
    const { roles } = (await admin.get('/roles').expect(200)).body.data;
    const faculty = roles.find((r) => r.code === 'FACULTY');
    const session = await loggedIn('faculty@campusattend.example', app);
    await admin.patch(`/roles/${faculty.id}/permissions`, { permissions: [] }).expect(200);
    await session.get('/departments').expect(403);
    await admin.patch(`/roles/${faculty.id}/permissions`, { permissions: ['departments.view'] }).expect(200);
    await session.get('/departments').expect(200);
    await admin.patch(`/roles/${faculty.id}/permissions`, { permissions: ['made.up'] }).expect(400);
    const adminRole = roles.find((r) => r.code === 'ADMIN');
    await admin.patch(`/roles/${adminRole.id}/permissions`, { permissions: ['audit.view'] }).expect(409);
  });
});

describe('audit log', () => {
  test('can be read and filtered by admins', async () => {
    const res = await admin.get('/audit-logs?action=DEPARTMENT_CREATED&pageSize=1').expect(200);
    expect(res.body.data[0]).toMatchObject({ action: 'DEPARTMENT_CREATED', actorEmail: 'admin@campusattend.example', entityType: 'department' });
    expect((await admin.get('/audit-logs?to=2000-01-01')).body.data).toEqual([]);
    expect((await admin.get('/audit-logs/actions')).body.data).toContain('LOGIN');
    await admin.get('/audit-logs?from=yesterday').expect(400);
  });

  test('date filters use Indian days', async () => {
    // 20:00 UTC on 4 March is 01:30 on 5 March in India.
    await pool.query(`INSERT INTO audit_logs (institute_id, action, entity_type, created_at)
                      VALUES (1, 'DATE_CHECK', 'test', '2026-03-04T20:00:00Z')`);
    const count = async (day) => (await admin.get(`/audit-logs?action=DATE_CHECK&from=${day}&to=${day}`)).body.data.length;
    expect([await count('2026-03-04'), await count('2026-03-05')]).toEqual([0, 1]);
  });

  test.each(['UPDATE audit_logs SET action = \'X\'', 'DELETE FROM audit_logs', 'TRUNCATE audit_logs'])(
    'the database refuses: %s', async (sql) => {
      await expect(pool.query(sql)).rejects.toThrow(/append-only/);
    });

  test('if the audit entry fails, the change is undone', async () => {
    await pool.query(`ALTER TABLE audit_logs ADD CONSTRAINT test_block CHECK (action <> 'DEPARTMENT_CREATED') NOT VALID`);
    try {
      const res = await admin.post('/departments', { code: 'CIV', name: 'Civil' }).expect(500);
      expect(res.body.error.message).not.toMatch(/constraint|audit/i);
    } finally {
      await pool.query('ALTER TABLE audit_logs DROP CONSTRAINT test_block');
    }
    const { rowCount } = await pool.query(`SELECT 1 FROM departments WHERE code = 'CIV'`);
    expect(rowCount).toBe(0);
  });
});
