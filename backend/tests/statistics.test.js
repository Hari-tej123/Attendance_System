const { pool, useDatabase } = require('./helpers/app');
const { buildCampus, created, done } = require('./helpers/campus');
const statistics = require('../src/repositories/statisticsRepository');
const { summarise } = require('../src/services/calculationService');
const { classDaysUntil } = require('../src/services/classDays');
const { today, addDays } = require('../src/utils/dates');

useDatabase();
let c;
let admin;
let theory;
const code = (res) => res.body.error?.code;
const list = async (promise) => (await promise.expect(200)).body;

/** A finalised offering with a teacher and students from the given departments. */
async function classroom(department, from, options = {}) {
  const offering = await c.offering({ department, rules: [...new Set(from)].map((d) => ({ category: 'CORE', departmentId: c.departments[d].id })), ...options });
  const person = await c.faculty(department);
  await admin.post(`/course-offerings/${offering.id}/faculty`, { facultyId: person.id }).expect(201);
  const students = [];
  for (const d of from) students.push(await c.student(d));
  await done(admin.post('/registrations/bulk', { offeringId: offering.id, studentIds: students.map((s) => s.id) }));
  await c.finalize(offering);
  return { offering, person, students, teacher: await c.as(person) };
}
/** Holds one class. marks: one letter per student. */
const LETTER = { P: 'PRESENT', A: 'ABSENT', D: 'ON_DUTY', E: 'EXCUSED' };
async function hold({ offering, students }, marks, props = {}) {
  const session = await created(admin.post('/attendance/sessions', {
    offeringId: offering.id, classDate: addDays(today(), -1), startTime: '09:00', endTime: '10:00', classTypeId: theory, confirmDay: true, ...props,
  }));
  if (marks) await created(admin.post(`/attendance/sessions/${session.id}/records`, { records: students.map((s, i) => ({ studentId: s.id, status: LETTER[marks[i]] })) }));
  return session;
}

let cse;
let ece;
let hodCse;
let hodEce;
beforeAll(async () => {
  c = await buildCampus();
  ({ admin } = c);
  theory = (await admin.get('/class-types')).body.data.find((t) => t.code === 'THEORY').id;
  await admin.patch(`/semesters/${c.semester.id}`, { workingWeekdays: [1, 2, 3, 4, 5, 6, 7] }).expect(200);
  cse = await classroom('CSE', ['CSE', 'CSE', 'CSE']);
  ece = await classroom('ECE', ['ECE', 'CSE', 'ECE']); // the second student is from CSE
  // CSE course: 4/4, 3/4 (exactly 75%), 2/4.   ECE course: 2/2, 1/2, and the third excused twice.
  for (const [i, marks] of ['PPP', 'PPP', 'PPA', 'DAA'].entries()) await hold(cse, marks, { classDate: addDays(today(), -10 + 2 * i) });
  await hold(ece, 'PPE', { classDate: addDays(today(), -3) });
  await hold(ece, 'PAE', { classDate: addDays(today(), -2) });
  const cancelled = await hold(cse, 'AAA', { classDate: addDays(today(), -1) });
  await done(admin.post(`/attendance/sessions/${cancelled.id}/cancel`, { reason: 'Ill' }));
  const heads = [];
  for (const department of ['CSE', 'ECE']) {
    const head = await c.faculty(department);
    await admin.post('/hod-assignments', { departmentId: c.departments[department].id, facultyId: head.id }).expect(201);
    heads.push(await c.as(head));
  }
  [hodCse, hodEce] = heads;
}, 60000);

describe('figures', () => {
  test('the department overview adds up its own courses', async () => {
    const view = await done(hodCse.get('/hod/dashboard'));
    expect(view.semester).toMatchObject({ id: c.semester.id });
    expect(view.totals).toMatchObject({ courses: 1, classes: 4, cancelled: 1, attended: 9, total: 12, percentage: 75 });
    // The CSE student at 1 of 2 in the ECE course counts for this HOD too.
    expect(view.below).toEqual({ enrolments: 2, students: 2 });
    for (const series of [view.weekly, view.monthly]) {
      expect(series.reduce((n, x) => n + x.classes, 0)).toBe(4);
      expect(series.reduce((n, x) => n + x.total, 0)).toBe(12);
    }
    for (const { startDate } of view.weekly) expect(new Date(`${startDate}T00:00:00Z`).getUTCDay()).toBe(1);
    for (const { startDate } of view.monthly) expect(startDate).toMatch(/-01$/);
  });

  test('course rows, students and defaulters', async () => {
    const { data: [course], meta } = await list(hodCse.get('/hod/courses'));
    expect(meta.total).toBe(1);
    expect(course).toMatchObject({ offeringId: cse.offering.id, students: 3, below: 1, classes: 4, cancelled: 1, percentage: 75, unsubmitted: 0, facultyNames: [cse.person.fullName] });

    const { data } = await list(hodCse.get('/hod/attendance'));
    expect(data.map((r) => [r.studentId, r.offeringId, r.percentage, r.standing])).toEqual([
      [cse.students[2].id, cse.offering.id, 50, 'BELOW'], [ece.students[1].id, ece.offering.id, 50, 'BELOW'],
      [cse.students[1].id, cse.offering.id, 75, 'WARNING'], [cse.students[0].id, cse.offering.id, 100, 'GOOD']]);
    const below = await list(hodCse.get('/hod/defaulters?pageSize=1&page=2'));
    expect(below.meta.total).toBe(2);
    expect(below.data).toHaveLength(1);
    expect((await list(hodCse.get('/hod/defaulters?page=9'))).meta.total).toBe(2);
    expect((await list(hodCse.get(`/hod/attendance?q=${cse.students[0].rollNumber}`))).data).toHaveLength(1);
    expect((await list(hodEce.get('/hod/attendance?standing=NO_CLASSES'))).data.map((r) => [r.studentId, r.percentage])).toEqual([[ece.students[2].id, null]]);
  });

  test('course statistics for its faculty', async () => {
    const view = await done(cse.teacher.get(`/course-offerings/${cse.offering.id}/statistics`));
    expect(view.course).toMatchObject({ classes: 4, percentage: 75, below: 1, students: 3 });
    const { data } = await list(cse.teacher.get(`/course-offerings/${cse.offering.id}/students`));
    expect(data.map((r) => r.standing)).toEqual(['GOOD', 'WARNING', 'BELOW']); // by roll number
    const mine = await done(cse.teacher.get('/faculty/me/dashboard'));
    expect(mine.courses.map((x) => x.offeringId)).toEqual([cse.offering.id]);
    expect(mine.totals).toMatchObject({ courses: 1, percentage: 75, below: 1 });
  });

  test('the institute overview, by department', async () => {
    const view = await done(admin.get('/admin/dashboard'));
    expect(view.departments.map((d) => [d.code, d.percentage, d.below, d.classes])).toEqual([['CSE', 75, 1, 4], ['ECE', 75, 1, 2]]);
    expect(view.totals).toMatchObject({ courses: 2, attended: 12, total: 16, percentage: 75 });
    expect(view.below).toEqual({ enrolments: 2, students: 2 });
    expect(view.people).toEqual({ students: 6, faculty: 4 });
    expect(view.gaps).toEqual([{ code: 'OFFERING_NOT_SCHEDULED', count: 2, examples: expect.arrayContaining([expect.objectContaining({ id: cse.offering.id })]) }]);
    expect(await done(admin.get(`/hod/dashboard?departmentId=${c.departments.ECE.id}`))).toMatchObject({ totals: { courses: 1, percentage: 75 } });
  });

  test('set-up gaps appear and disappear', async () => {
    const gaps = async () => Object.fromEntries((await done(admin.get('/admin/dashboard'))).gaps.map((g) => [g.code, g.count]));
    const empty = await c.offering({ department: 'ECE' });
    expect(await gaps()).toMatchObject({ OFFERING_WITHOUT_FACULTY: 1, OFFERING_WITHOUT_STUDENTS: 1, OFFERING_NOT_FINALIZED: 1 });
    await admin.post('/departments', { code: 'ME', name: 'Mechanical' }).expect(201);
    expect(await gaps()).toMatchObject({ DEPARTMENT_WITHOUT_HOD: 1 });
    await done(admin.patch(`/course-offerings/${empty.id}`, { status: 'CANCELLED' }));
    expect(await gaps()).toEqual({ OFFERING_NOT_SCHEDULED: 2, DEPARTMENT_WITHOUT_HOD: 1 });
  });

  test('the SQL standing always agrees with the calculation service', async () => {
    const pairs = [];
    for (let total = 0; total <= 45; total += 1) for (let attended = 0; attended <= total; attended += 1) pairs.push([attended, total]);
    const { rows } = await pool.query(
      `SELECT ${statistics.STANDING} AS standing FROM unnest($1::int[], $2::int[]) WITH ORDINALITY AS t (attended, total, i), (SELECT 75 AS required_percent, 80 AS warning_percent) p ORDER BY i`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])]);
    expect(rows.map((r) => r.standing)).toEqual(pairs.map(([a, t]) => summarise(a, t, { requiredPercent: 75, warningPercent: 80 }).standing));
  });
});

describe('the student’s pages', () => {
  let session;
  const [first, second] = [0, 1];
  beforeAll(async () => { session = await c.as(cse.students[second]); });

  test('overview, course detail and history', async () => {
    const view = await done(session.get('/students/me/dashboard'));
    expect(view.courses).toEqual([expect.objectContaining({ offeringId: cse.offering.id, percentage: 75, standing: 'WARNING' })]);
    expect(view.recent).toHaveLength(5);
    const detail = await done(session.get(`/students/me/attendance/${cse.offering.id}`));
    expect(detail.course).toMatchObject({ attended: 3, total: 4 });
    expect(detail.monthly.reduce((n, x) => n + x.attended, 0)).toBe(3);

    const { data, meta } = await list(session.get('/students/me/attendance/history'));
    expect(meta.total).toBe(5);
    expect(data.map((r) => [r.status, r.isCancelled])).toEqual([['ABSENT', true], ['ABSENT', false], ['PRESENT', false], ['PRESENT', false], ['PRESENT', false]]);
    expect((await list(session.get('/students/me/attendance/history?status=ABSENT'))).meta.total).toBe(1);
    expect((await list(session.get(`/students/me/attendance/history?from=${addDays(today(), -8)}&to=${addDays(today(), -6)}`))).meta.total).toBe(2);
  });

  test('approved exemptions', async () => {
    const other = await c.as(cse.students[first]);
    const { data } = await list(other.get('/students/me/attendance/history?exempt=true'));
    expect(data.map((r) => [r.status, r.treatment])).toEqual([['ON_DUTY', 'ATTENDED']]);
    const excused = await c.as(ece.students[2]);
    expect((await list(excused.get('/students/me/attendance/history?exempt=true'))).data.map((r) => r.status)).toEqual(['EXCUSED', 'EXCUSED']);
  });

  test('calendar month with holidays', async () => {
    const day = addDays(today(), -4);
    await created(admin.post(`/semesters/${c.semester.id}/calendar`, { eventType: 'HOLIDAY', title: 'Festival', startDate: day, endDate: day }));
    const view = await done(session.get(`/students/me/attendance/calendar?month=${day.slice(0, 7)}`));
    expect(view.events).toEqual([{ eventType: 'HOLIDAY', title: 'Festival', startDate: day, endDate: day }]);
    expect(view.classes.every((r) => r.classDate.startsWith(day.slice(0, 7)))).toBe(true);
    await session.get('/students/me/attendance/calendar?month=2026-13').expect(400);
  });

  test('a new student sees empty pages, not errors', async () => {
    const fresh = await c.as(await c.student());
    expect(await done(fresh.get('/students/me/dashboard'))).toMatchObject({ courses: [], recent: [] });
    expect((await list(fresh.get('/students/me/attendance/history'))).data).toEqual([]);
  });
});

describe('who can see what (SRS 13.5)', () => {
  test('students see only their own attendance', async () => {
    const session = await c.as(cse.students[0]);
    const other = cse.students[1].id;
    for (const path of [`/students/${other}/attendance`, `/students/${other}/attendance/history`, `/students/${other}/attendance/${cse.offering.id}`,
      '/hod/dashboard', '/hod/attendance', '/hod/defaulters', '/admin/dashboard', '/faculty/me/dashboard', '/attendance/unsubmitted',
      `/course-offerings/${cse.offering.id}/statistics`, `/course-offerings/${cse.offering.id}/students`]) await session.get(path).expect(403);
    // Not registered for this course, and unable to ask as someone else.
    await session.get(`/students/me/attendance/${ece.offering.id}`).expect(404);
    await session.get(`/students/me/attendance/history?studentId=${other}`).expect(400);
  });

  test('faculty see only their courses, and only those courses of a student', async () => {
    await cse.teacher.get(`/course-offerings/${ece.offering.id}/statistics`).expect(404);
    await cse.teacher.get(`/course-offerings/${ece.offering.id}/students`).expect(404);
    await cse.teacher.get('/hod/dashboard').expect(403);
    await cse.teacher.get('/admin/dashboard').expect(403);
    await cse.teacher.get(`/students/${ece.students[0].id}/attendance`).expect(404);

    // One student in both courses: each teacher sees their own course only.
    const both = ece.students[1];
    await c.register(cse.offering, both, { exceptionReason: 'Transfer' }).expect(201);
    const seen = async (session) => (await done(session.get(`/students/${both.id}/attendance`))).courses.map((x) => x.offeringId);
    expect(await seen(cse.teacher)).toEqual([cse.offering.id]);
    expect(await seen(ece.teacher)).toEqual([ece.offering.id]);
    await cse.teacher.get(`/students/${both.id}/attendance/${ece.offering.id}`).expect(404);
    const { data } = await list(cse.teacher.get(`/students/${both.id}/attendance/history`));
    expect(data.filter((r) => r.offeringId === ece.offering.id)).toEqual([]);
    expect((await seen(admin)).sort((a, b) => a - b)).toEqual([cse.offering.id, ece.offering.id]);
  });

  test('HODs see their department’s courses and their own students everywhere, nothing else', async () => {
    await hodCse.get(`/course-offerings/${ece.offering.id}/statistics`).expect(404);
    await hodCse.get(`/hod/dashboard?departmentId=${c.departments.ECE.id}`).expect(403);
    await hodCse.get(`/hod/attendance?departmentId=${c.departments.ECE.id}`).expect(403);
    await hodCse.get(`/attendance/unsubmitted?departmentId=${c.departments.ECE.id}`).expect(403);
    await hodCse.get('/admin/dashboard').expect(403);
    // Another department's student, registered only there.
    await hodCse.get(`/students/${ece.students[0].id}/attendance`).expect(404);
    // Their own student in another department's course.
    const mine = ece.students[1];
    expect((await done(hodCse.get(`/students/${mine.id}/attendance/${ece.offering.id}`))).course).toMatchObject({ attended: 1, total: 2 });
    // The other HOD owns the course, so sees that student in it, but not in the CSE course.
    expect((await done(hodEce.get(`/students/${mine.id}/attendance`))).courses.map((x) => x.offeringId)).toEqual([ece.offering.id]);
    const rows = (await list(hodEce.get('/hod/attendance'))).data;
    expect(rows.every((r) => r.offeringId === ece.offering.id)).toBe(true);
    expect((await list(hodEce.get('/hod/courses'))).data.map((x) => x.offeringId)).toEqual([ece.offering.id]);
  });

  test('an HOD who is no longer in office sees nothing', async () => {
    const former = await c.faculty('ECE');
    const session = await c.as(former);
    await pool.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'HOD'`, [former.userId]);
    expect(code(await session.get('/hod/dashboard').expect(403))).toBe('NOT_HOD');
  });
});

describe('classes without attendance', () => {
  let room;
  let partner;
  const day = addDays(today(), -3);
  const waiting = async (session, query = '') => (await list(session.get(`/attendance/unsubmitted?offeringId=${room.offering.id}${query}`))).data;
  beforeAll(async () => {
    room = await classroom('CSE', ['CSE']);
    partner = await c.faculty();
    await admin.post(`/course-offerings/${room.offering.id}/faculty`, { facultyId: partner.id }).expect(201);
    const table = await created(admin.post('/timetables', { semesterId: c.semester.id, departmentId: c.departments.CSE.id }));
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
    await admin.post(`/timetables/${table.id}/slots`, { offeringId: room.offering.id, classTypeId: theory, weekday, startTime: '09:00', endTime: '10:00', facultyId: room.person.id }).expect(201);
    expect(await waiting(admin)).toEqual([]); // still a draft
    await admin.post(`/timetables/${table.id}/publish`).expect(200);
  });

  test('come from the timetable, for the teacher it names', async () => {
    const rows = await waiting(room.teacher, '&mine=true');
    expect(rows.map((r) => r.classDate)).toEqual([0, 7, 14, 21].map((n) => addDays(day, -n)).filter((d) => d >= c.START));
    expect(rows[0]).toMatchObject({ sessionId: null, startTime: '09:00', needsAdmin: false, facultyNames: [room.person.fullName] });
    expect(rows.at(-1).needsAdmin).toBe(true);
    expect(await waiting(await c.as(partner), '&mine=true')).toEqual([]);
    expect(await waiting(hodCse)).toHaveLength(rows.length);
    expect(await waiting(ece.teacher)).toEqual([]);
    expect(await waiting(hodEce)).toEqual([]);
    const report = (await list(hodCse.get('/hod/faculty-reports'))).data;
    expect(report[0]).toMatchObject({ facultyId: room.person.id, unsubmitted: rows.length, submitted: 0, lastSubmittedAt: null });
    expect(report.find((f) => f.facultyId === partner.id)).toMatchObject({ unsubmitted: 0 });
    expect((await done(admin.get('/admin/dashboard'))).totals.unsubmitted).toBe(rows.length);
  });

  test('leave the list when submitted, cancelled or on a holiday; an opened class stays', async () => {
    const before = (await waiting(admin)).length;
    const slotId = (await waiting(admin))[0].slotId;
    const { id } = await created(room.teacher.post('/attendance/sessions', { offeringId: room.offering.id, slotId, classDate: day }));
    expect((await waiting(admin))[0]).toMatchObject({ classDate: day, sessionId: id });
    expect(await waiting(admin)).toHaveLength(before);
    await created(room.teacher.post(`/attendance/sessions/${id}/records`, { records: [{ studentId: room.students[0].id, status: 'PRESENT' }] }));
    expect(await waiting(admin)).toHaveLength(before - 1);
    expect((await list(hodCse.get(`/hod/faculty-reports?q=${room.person.facultyCode}`))).data).toEqual([
      expect.objectContaining({ submitted: 1, late: 1, unsubmitted: before - 1, courses: 1 })]);

    const [next, last] = [addDays(day, -7), addDays(day, -14)];
    const cancelled = await created(admin.post('/attendance/sessions', { offeringId: room.offering.id, slotId, classDate: next }));
    await done(admin.post(`/attendance/sessions/${cancelled.id}/cancel`, { reason: 'Rain' }));
    expect(await waiting(admin)).toHaveLength(before - 2);
    await created(admin.post(`/semesters/${c.semester.id}/calendar`, { eventType: 'HOLIDAY', title: 'Strike', startDate: last, endDate: last }));
    expect(await waiting(admin)).toHaveLength(before - 3);
  });
});

test('class days follow holidays, exams and swapped days', () => {
  const semester = { startDate: '2026-08-03', endDate: '2026-08-31', workingWeekdays: [1, 2, 3, 4, 5] }; // from a Monday
  const events = [
    { eventType: 'HOLIDAY', startDate: '2026-08-04', endDate: '2026-08-05' },
    { eventType: 'WORKING_DAY', startDate: '2026-08-08', endDate: '2026-08-08', followsWeekday: 2 },
  ];
  expect(classDaysUntil(semester, '2026-08-10', events)).toEqual([
    { date: '2026-08-03', weekday: 1 }, { date: '2026-08-06', weekday: 4 }, { date: '2026-08-07', weekday: 5 },
    { date: '2026-08-08', weekday: 2 }, { date: '2026-08-10', weekday: 1 }]);
});
