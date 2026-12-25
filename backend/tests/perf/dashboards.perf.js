const http = require('node:http');
const { pool, useDatabase, createApp, createUser, loggedIn } = require('../helpers/app');
const { nameOf } = require('../helpers/names');
const { today, addDays } = require('../../src/utils/dates');

// Not part of `npm test`: run with `npm run perf`. Builds an institute-sized semester (5,000
// students, 300 courses, 1.35 million attendance records) and times every dashboard request,
// then again with many people at once. NFR-001 allows 2 seconds for a page and NFR-002 3 seconds for a submission.

const LIMIT_MS = 2000;
const START = addDays(today(), -105);

useDatabase();
let admin;
let hod;
let teacher;
let student;

beforeAll(async () => {
  const adminId = await createUser('admin@campusattend.example', ['ADMIN']);
  // One connection without foreign key checks: these rows are built from the referenced tables.
  const client = await pool.connect();
  await client.query('SET session_replication_role = replica');
  await client.query('SET statement_timeout = 0'); // the app's limit is for requests, not for building this data
  const run = (sql, values) => client.query(sql, values);
  await run(`INSERT INTO departments (institute_id, code, name) SELECT 1, 'D' || i, 'Department ' || i FROM generate_series(1, 10) i`);
  await run(`INSERT INTO programmes (department_id, code, name, duration_semesters) SELECT id, 'BT', 'B.Tech', 8 FROM departments`);
  await run(`INSERT INTO batches (programme_id, admission_year, name) SELECT id, 2025, 'Batch ' || id FROM programmes`);
  await run(`INSERT INTO users (institute_id, email, full_name, password_hash, must_change_password)
    SELECT 1, kind || i || '@campusattend.example', ($2::text[])[i], (SELECT password_hash FROM users WHERE id = $1), false
    FROM (SELECT 'student' AS kind, i FROM generate_series(1, 5000) i UNION ALL SELECT 'faculty', i FROM generate_series(1, 200) i) x`, [adminId, Array.from({ length: 5000 }, (_, i) => nameOf(i))]);
  await run(`INSERT INTO user_roles (user_id, role_id) SELECT u.id, r.id FROM users u JOIN roles r ON (r.code = 'STUDENT' AND u.email LIKE 'student%')
    OR (r.code = 'FACULTY' AND u.email LIKE 'faculty%') OR (r.code = 'HOD' AND u.email = 'faculty1@campusattend.example')`);
  await run(`INSERT INTO students (institute_id, user_id, roll_number, batch_id, current_semester_no, section)
    SELECT 1, u.id, 'R' || lpad(substr(u.email, 8, strpos(u.email, '@') - 8), 5, '0'), (SELECT min(id) FROM batches) + substr(u.email, 8, strpos(u.email, '@') - 8)::int % 10, 3, 'A' FROM users u WHERE email LIKE 'student%'`);
  await run(`INSERT INTO faculty (institute_id, user_id, faculty_code, department_id, designation)
    SELECT 1, u.id, 'F' || substr(u.email, 8, strpos(u.email, '@') - 8), (SELECT min(id) FROM departments) + substr(u.email, 8, strpos(u.email, '@') - 8)::int % 10, 'Professor' FROM users u WHERE email LIKE 'faculty%'`);
  await run(`INSERT INTO hod_assignments (department_id, faculty_id, start_date, assigned_by) SELECT department_id, id, $1, $2 FROM faculty WHERE faculty_code = 'F1'`, [START, adminId]);
  const { rows: [year] } = await run(`INSERT INTO academic_years (institute_id, name, start_date, end_date) VALUES (1, '2026-2027', $1, $2) RETURNING id`, [START, addDays(START, 360)]);
  await run(`INSERT INTO semesters (academic_year_id, term, start_date, end_date, status, working_weekdays) VALUES ($1, 'ODD', $2, $3, 'ACTIVE', '{1,2,3,4,5}')`, [year.id, START, addDays(START, 126)]);
  await run(`INSERT INTO courses (institute_id, department_id, code, name, credits, category)
    SELECT 1, (SELECT min(id) FROM departments) + i % 10, 'C' || i, 'Course ' || i, 3, 'CORE' FROM generate_series(1, 300) i`);
  await run(`INSERT INTO course_offerings (course_id, semester_id, department_id, capacity, policy_id, status, finalized_at, finalized_by)
    SELECT c.id, s.id, c.department_id, 200, p.id, 'ACTIVE', now(), $1 FROM courses c, semesters s, attendance_policies p`, [adminId]);
  await run(`INSERT INTO faculty_assignments (offering_id, faculty_id, start_date, assigned_by)
    SELECT o.id, (SELECT min(id) FROM faculty) + o.id % 200, $1, $2 FROM course_offerings o`, [START, adminId]);
  await run(`INSERT INTO course_registrations (student_id, offering_id, category, status, effective_from, source, requested_by)
    SELECT s.id, (SELECT min(id) FROM course_offerings) + (s.id * 7 + k * 50) % 300, 'CORE', 'ACTIVE', $1, 'BULK', $2 FROM students s, generate_series(0, 5) k`, [START, adminId]);
  await run(`INSERT INTO timetable (semester_id, department_id, status, published_at, published_by)
    SELECT s.id, d.id, 'PUBLISHED', now(), $1 FROM semesters s, departments d`, [adminId]);
  await run(`INSERT INTO timetable_slots (timetable_id, offering_id, class_type_id, weekday, start_time, end_time, effective_from)
    SELECT t.id, o.id, (SELECT min(id) FROM class_types), w, make_time(9 + (o.id % 8)::int, 0, 0), make_time(10 + (o.id % 8)::int, 0, 0), $1
    FROM course_offerings o JOIN timetable t ON t.department_id = o.department_id, unnest('{1,3,5}'::int[]) w`, [START]);
  // 15 weeks of 3 classes. About one class in 50 was never recorded.
  await run(`INSERT INTO attendance_sessions (offering_id, slot_id, class_type_id, class_date, start_time, end_time, status, created_by, submitted_by, submitted_at)
    SELECT sl.offering_id, sl.id, sl.class_type_id, d::date, sl.start_time, sl.end_time, 'SUBMITTED', $2, f.user_id, d + interval '18 hours'
    FROM generate_series($1::date, CURRENT_DATE - 1, '1 day') d JOIN timetable_slots sl ON sl.weekday = extract(isodow FROM d)
    JOIN faculty_assignments fa ON fa.offering_id = sl.offering_id JOIN faculty f ON f.id = fa.faculty_id
    WHERE (sl.id * 31 + extract(doy FROM d)::int) % 50 <> 0`, [START, adminId]);
  await run(`INSERT INTO attendance_records (session_id, offering_id, student_id, registration_id, status, marked_by)
    SELECT s.id, s.offering_id, r.student_id, r.id, CASE WHEN (s.id * 7919 + r.student_id * 104729) % 100 < 60 + r.student_id % 40 THEN 'PRESENT' ELSE 'ABSENT' END, $1
    FROM attendance_sessions s JOIN course_registrations r ON r.offering_id = s.offering_id`, [adminId]);
  await run('VACUUM ANALYZE');
  const { rows: [{ n }] } = await run('SELECT count(*) AS n FROM attendance_records');
  await client.query('RESET session_replication_role');
  client.release();
  console.log(`${n} attendance records`);
  const app = createApp();
  [admin, hod, teacher, student] = await Promise.all(['admin', 'faculty1', 'faculty2', 'student1'].map((name) => loggedIn(`${name}@campusattend.example`, app)));
}, 300000);

test('every dashboard request answers within the limit', async () => {
  const offeringId = (await teacher.get('/faculty/me/dashboard')).body.data.courses[0].offeringId;
  const own = (await student.get('/students/me/dashboard')).body.data.courses[0].offeringId;
  const month = addDays(today(), -30).slice(0, 7);
  const requests = [
    [admin, '/admin/dashboard'], [admin, '/hod/dashboard'], [admin, '/hod/courses'], [admin, '/hod/attendance'], [admin, '/hod/defaulters'],
    [admin, '/hod/faculty-reports'], [admin, '/attendance/unsubmitted'], [admin, '/attendance/sessions'],
    [hod, '/hod/dashboard'], [hod, '/hod/courses'], [hod, '/hod/attendance'], [hod, '/hod/attendance?q=R00010'], [hod, '/hod/defaulters'],
    [hod, '/hod/faculty-reports'], [hod, '/attendance/unsubmitted'],
    [teacher, '/faculty/me/dashboard'], [teacher, `/course-offerings/${offeringId}/statistics`], [teacher, `/course-offerings/${offeringId}/students`],
    [teacher, '/attendance/unsubmitted?mine=true'],
    [student, '/students/me/dashboard'], [student, '/students/me/attendance'], [student, `/students/me/attendance/${own}`],
    [student, '/students/me/attendance/history'], [student, `/students/me/attendance/calendar?month=${month}`],
    [admin, '/reports/department'], [admin, '/reports/defaulters'], [admin, '/reports/attendance-trends'], [admin, '/reports/defaulters?format=xlsx'],
    [hod, '/reports/defaulters'], [teacher, `/reports/course?offeringId=${offeringId}`], [student, '/students/me/report?view=classes'],
  ];
  const slow = [];
  const report = [];
  for (const [session, path] of requests) {
    const times = [];
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      await session.get(path).expect(200);
      times.push(performance.now() - start);
    }
    const worst = Math.round(Math.max(...times));
    report.push(`${String(worst).padStart(6)} ms  ${path}`);
    if (worst > LIMIT_MS) slow.push(path);
  }
  console.log(report.join('\n'));
  expect(slow).toEqual([]);
}, 300000);

test('pages and submissions stay within the limits with 150 people at once', async () => {
  const server = http.createServer(createApp()).listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  const range = (from, n, name) => Array.from({ length: n }, (_, i) => `${name}${from + i}@campusattend.example`);
  const login = async (emails) => {
    const sessions = [];
    for (let i = 0; i < emails.length; i += 25) sessions.push(...await Promise.all(emails.slice(i, i + 25).map((e) => loggedIn(e, server))));
    return sessions;
  };
  const students = await login(range(100, 100, 'student'));
  const teachers = await login(range(100, 48, 'faculty'));
  const [head, office] = await login(['faculty1@campusattend.example', 'admin@campusattend.example']);

  const classes = await Promise.all(teachers.map(async (t) => {
    const { offeringId } = (await t.get('/faculty/me/dashboard').expect(200)).body.data.courses[0];
    const { body } = await t.post('/attendance/sessions', { offeringId, classDate: today(), startTime: '07:00', endTime: '08:00', classTypeId: 1, confirmDay: true }).expect(201);
    return { t, id: body.data.id };
  }));

  const pages = [];
  const submissions = [];
  const timed = async (list, request, status) => {
    const start = performance.now();
    await request.expect(status);
    list.push(performance.now() - start);
  };
  const end = performance.now() + 15_000;
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  // Each person opens a page, looks at it for 1 to 3 seconds and opens the next.
  const visit = async (session, paths) => {
    for (let i = 0; performance.now() < end; i += 1) {
      await sleep(1000 + Math.random() * 2000);
      await timed(pages, session.get(paths[i % paths.length]), 200);
    }
  };
  const submit = async ({ t, id }, i) => {
    await sleep(3000 + (i % 4) * 2500); // twelve classes end at the same moment, four times
    const { body: { data } } = await t.get(`/attendance/sessions/${id}/roster`).expect(200);
    expect(data.length).toBeGreaterThanOrEqual(70);
    await timed(submissions, t.post(`/attendance/sessions/${id}/records`, { records: data.map((s) => ({ studentId: s.studentId, status: 'PRESENT' })) }), 201);
  };
  await Promise.all([
    ...students.map((s) => visit(s, ['/students/me/dashboard', '/students/me/attendance', '/students/me/attendance/history', '/notifications'])),
    ...teachers.map((t) => visit(t, ['/faculty/me/dashboard', '/faculty/me/courses', '/attendance/sessions'])),
    visit(head, ['/hod/dashboard', '/hod/courses', '/hod/defaulters', '/reports/defaulters']),
    visit(office, ['/admin/dashboard', '/hod/attendance', '/reports/department']),
    ...classes.map(submit),
  ]);
  server.close();
  const at = (list, share) => Math.round([...list].sort((a, b) => a - b)[Math.ceil(list.length * share) - 1]);
  console.log(['pages', 'submissions'].map((name) => {
    const list = { pages, submissions }[name];
    return `${list.length} ${name}: half within ${at(list, 0.5)} ms, 95% within ${at(list, 0.95)} ms, slowest ${at(list, 1)} ms`;
  }).join('\n'));
  expect(submissions).toHaveLength(48);
  expect(at(pages, 0.95)).toBeLessThan(LIMIT_MS);
  expect(at(submissions, 1)).toBeLessThan(3000);
}, 120000);
