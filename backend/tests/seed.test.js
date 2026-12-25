const { execFileSync } = require('node:child_process');
const path = require('node:path');
const people = require('../scripts/demoPeople');
const { pool, createApp, useDatabase, loggedIn } = require('./helpers/app');

useDatabase();

test('the demo data loads, follows the rules and can be run twice', async () => {
  const { rows: [{ db }] } = await pool.query('SELECT current_database() AS db');
  const url = new URL(pool.options.connectionString);
  url.pathname = `/${db}`;
  const seed = () => execFileSync(process.execPath, [path.join(__dirname, '../scripts/seed.js')], {
    env: { ...process.env, NODE_ENV: 'development', DATABASE_URL: url.href, LOG_LEVEL: 'silent' }, encoding: 'utf8',
  });
  expect(seed()).toMatch(/Demo data added/);
  expect(seed()).toMatch(/already there/);

  const admin = await loggedIn(people.admin.email, createApp(), 'Campus-Demo-1');
  expect((await admin.get('/students?pageSize=1')).body.meta.total).toBe(66);
  const timetables = (await admin.get('/timetables')).body.data;
  expect(timetables.map((t) => t.status)).toEqual(['PUBLISHED', 'PUBLISHED', 'PUBLISHED']);
  for (const { id } of timetables) expect((await admin.get(`/timetables/${id}`)).body.data.conflicts).toEqual([]);

  const student = await loggedIn(people.students[0].email, createApp(), 'Campus-Demo-1');
  const categories = (await student.get('/students/me/courses')).body.data.map((r) => r.category);
  expect(new Set(categories)).toEqual(new Set(['CORE', 'OPEN_ELECTIVE', 'NPTEL']));
  expect((await student.get('/students/me/available-offerings')).body.data.map((o) => o.courseCode)).toEqual(['ECE391', 'ME350']);

  const hod = await loggedIn(people.faculty[0].email, createApp(), 'Campus-Demo-1');
  expect((await hod.get('/auth/me')).body.data.roles).toEqual(['FACULTY', 'HOD']);
  expect((await pool.query('SELECT 1 FROM hod_assignments')).rowCount).toBe(3);

  // Several weeks of attendance, with some students below 75%.
  const total = async (query) => (await admin.get(`/attendance/sessions?pageSize=1&${query}`)).body.meta.total;
  expect(await total('status=SUBMITTED')).toBeGreaterThan(300);
  expect(await total('status=CANCELLED')).toBeGreaterThan(5);
  expect(await total('status=OPEN')).toBe(0);
  const standings = new Set();
  for (const { email } of people.students.slice(0, 11)) {
    const session = await loggedIn(email, createApp(), 'Campus-Demo-1');
    for (const course of (await session.get('/students/me/attendance')).body.data) standings.add(course.standing);
  }
  for (const standing of ['GOOD', 'WARNING', 'BELOW']) expect(standings).toContain(standing);

  // Correction requests in every state, and warnings.
  const states = (await admin.get('/attendance-requests')).body.data.map((r) => r.status).sort();
  expect(states).toEqual(['APPROVED', 'ESCALATED', 'PENDING', 'PENDING', 'REJECTED']);
  const types = (await pool.query('SELECT DISTINCT type FROM notifications ORDER BY type')).rows.map((r) => r.type);
  expect(types).toEqual(['LOW_ATTENDANCE', 'REQUEST_DECIDED', 'REQUEST_ESCALATED', 'REQUEST_RECEIVED']);
}, 180000); // about 30 seconds on mains power, twice that on a laptop battery
