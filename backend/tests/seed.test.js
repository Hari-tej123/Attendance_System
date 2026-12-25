const { execFileSync } = require('node:child_process');
const path = require('node:path');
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

  const admin = await loggedIn('admin@nit.example', createApp(), 'Campus-Demo-1');
  expect((await admin.get('/students?pageSize=1')).body.meta.total).toBe(66);
  const timetables = (await admin.get('/timetables')).body.data;
  expect(timetables.map((t) => t.status)).toEqual(['PUBLISHED', 'PUBLISHED', 'PUBLISHED']);
  for (const { id } of timetables) expect((await admin.get(`/timetables/${id}`)).body.data.conflicts).toEqual([]);

  const student = await loggedIn('student1@nit.example', createApp(), 'Campus-Demo-1');
  const categories = (await student.get('/students/me/courses')).body.data.map((r) => r.category);
  expect(new Set(categories)).toEqual(new Set(['CORE', 'OPEN_ELECTIVE', 'NPTEL']));
  expect((await student.get('/students/me/available-offerings')).body.data.map((o) => o.courseCode)).toEqual(['ECE391', 'ME350']);
}, 60000);
