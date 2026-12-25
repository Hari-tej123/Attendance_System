const { pool, useDatabase, createUser, loggedIn, auditRows } = require('./helpers/app');
const { buildCampus, created, done } = require('./helpers/campus');
const { today, addDays } = require('../src/utils/dates');

useDatabase();
let c;
let admin;
beforeAll(async () => {
  c = await buildCampus();
  ({ admin } = c);
});

describe('academic structure', () => {
  test('simple records are created, listed, changed, audited and unique', async () => {
    const list = await admin.get(`/programmes?departmentId=${c.departments.CSE.id}`).expect(200);
    expect(list.body.data).toMatchObject([{ code: 'BT', departmentCode: 'CSE', durationSemesters: 8 }]);
    await admin.patch(`/programmes/${c.programmes.CSE.id}`, { name: 'Computing' }).expect(200);
    expect((await auditRows('PROGRAMME_UPDATED'))[0]).toMatchObject({ old_value: { name: 'B.Tech CSE' }, new_value: { name: 'Computing' } });
    const again = await admin.post('/programmes', { departmentId: c.departments.CSE.id, code: 'bt', name: 'X', durationSemesters: 8 }).expect(409);
    expect(again.body.error).toMatchObject({ code: 'DUPLICATE', details: [{ field: 'code' }] });
    await admin.post('/programmes', { departmentId: 99999, code: 'Z', name: 'X', durationSemesters: 8 }).expect(400);
    await admin.post('/classrooms', { code: 'A-101', building: 'Main', capacity: 80 }).expect(201);
    await admin.post('/class-types', { code: 'STUDIO', name: 'Studio' }).expect(201);
  });

  test('inactive records cannot be chosen', async () => {
    const d = await created(admin.post('/departments', { code: 'OLD', name: 'Old' }));
    await admin.patch(`/departments/${d.id}`, { isActive: false }).expect(200);
    await admin.post('/programmes', { departmentId: d.id, code: 'Q', name: 'X', durationSemesters: 8 }).expect(400);
  });

  test('semester dates are checked', async () => {
    const base = { academicYearId: c.year.id, term: 'EVEN', startDate: addDays(c.END, 10), endDate: addDays(c.END, 100) };
    await admin.post('/semesters', { ...base, endDate: base.startDate }).expect(400);
    await admin.post('/semesters', { ...base, endDate: addDays(c.END, 900) }).expect(400);
    await admin.post('/semesters', { ...base, registrationOpensAt: '2026-01-01T00:00:00+05:30' }).expect(400);
    await admin.post('/semesters', { ...base, term: 'ODD' }).expect(409);
    const even = await created(admin.post('/semesters', base));
    expect(even).toMatchObject({ academicYear: '2026-2027', status: 'PLANNED', workingWeekdays: [1, 2, 3, 4, 5] });
  });

  test('calendar entries stay inside the semester and can be removed', async () => {
    const path = `/semesters/${c.semester.id}/calendar`;
    const holiday = { eventType: 'HOLIDAY', title: 'Festival', startDate: c.START, endDate: c.START };
    await admin.post(path, { ...holiday, startDate: addDays(c.START, -1) }).expect(400);
    await admin.post(path, { ...holiday, followsWeekday: 1 }).expect(400);
    const entry = await created(admin.post(path, holiday));
    await admin.post(path, { eventType: 'WORKING_DAY', title: 'Saturday as Monday', startDate: addDays(c.START, 5), endDate: addDays(c.START, 5), followsWeekday: 1 }).expect(201);
    expect((await admin.get(path)).body.data).toHaveLength(2);
    await admin.agent.delete(`/api/v1/calendar-events/${entry.id}`).expect(403); // no CSRF token
    await admin.del(`/calendar-events/${entry.id}`).expect(200);
    await admin.del(`/calendar-events/${entry.id}`).expect(404);
    expect((await admin.get(path)).body.data).toHaveLength(1);
  });
});

describe('students and faculty', () => {
  test('a student gets a profile and a login together', async () => {
    const res = await created(admin.post('/students', {
      rollNumber: 'cs25001', fullName: 'Ritika Bansal', email: 'cs25001@campusattend.example', batchId: c.batches.CSE.id, currentSemesterNo: 3, section: 'a',
    }));
    expect(res.student).toMatchObject({ rollNumber: 'CS25001', section: 'A', departmentCode: 'CSE', programmeCode: 'BT', status: 'ACTIVE' });
    expect(res.temporaryPassword).toHaveLength(14);
    const clash = await admin.post('/students', {
      rollNumber: 'CS25001', fullName: 'Joel Pinto', email: 'other@campusattend.example', batchId: c.batches.CSE.id, currentSemesterNo: 3 }).expect(409);
    expect(clash.body.error.code).toBe('ROLL_NUMBER_TAKEN');
    expect((await pool.query(`SELECT 1 FROM users WHERE email = 'other@campusattend.example'`)).rowCount).toBe(0);
    const updated = await done(admin.patch(`/students/${res.student.id}`, { fullName: 'Ritika Bansal Rao', section: 'B', batchId: c.batches.ECE.id }));
    expect(updated).toMatchObject({ fullName: 'Ritika Bansal Rao', section: 'B', departmentCode: 'ECE' });
    await admin.patch(`/students/${res.student.id}`, { currentSemesterNo: 9 }).expect(400);
  });

  test('moving a batch up is safe to repeat', async () => {
    const batch = await created(admin.post('/batches', { programmeId: c.programmes.ECE.id, admissionYear: 2023, name: 'ECE 2023' }));
    const [a] = [await c.student('ECE', { batchId: batch.id, currentSemesterNo: 7 }), await c.student('ECE', { batchId: batch.id, currentSemesterNo: 7 })];
    const promote = () => admin.post('/students/promote', { batchId: batch.id, fromSemesterNo: 7 });
    expect(await done(promote())).toEqual({ moved: 2 });
    expect(await done(promote())).toEqual({ moved: 0 });
    expect((await admin.get(`/students/${a.id}`)).body.data.currentSemesterNo).toBe(8);
    await admin.post('/students/promote', { batchId: batch.id, fromSemesterNo: 8 }).expect(400);
  });

  test('an administrator can also become faculty', async () => {
    await createUser('dean@campusattend.example', ['ADMIN']);
    const body = { facultyCode: 'F900', fullName: 'Sudhakar Moharana', email: 'dean@campusattend.example', departmentId: c.departments.CSE.id, designation: 'Professor' };
    await admin.post('/faculty', body).expect(409);
    const res = await created(admin.post('/faculty', { ...body, linkExisting: true }));
    expect(res.temporaryPassword).toBeNull();
    const { body: me } = await (await loggedIn('dean@campusattend.example', c.app)).get('/auth/me');
    expect(me.data.roles).toEqual(['FACULTY', 'ADMIN']);
    await admin.post('/faculty', { ...body, facultyCode: 'F901', linkExisting: true }).expect(400);
  });
});

describe('HOD scope', () => {
  test('an HOD sees only their own department, from the day assigned until replaced', async () => {
    const first = await c.faculty('CSE');
    const second = await c.faculty('CSE');
    const own = await c.student('CSE');
    const other = await c.student('ECE');
    const hod = await c.as(first);
    await hod.get('/students').expect(403);

    const assign = (facultyId, startDate) => admin.post('/hod-assignments', { departmentId: c.departments.CSE.id, facultyId, startDate });
    await assign(first.id).expect(201);
    await hod.get(`/students/${own.id}`).expect(200);
    await hod.get(`/students/${other.id}`).expect(403);
    const listed = (await hod.get('/students?pageSize=100')).body.data;
    expect(new Set(listed.map((s) => s.departmentCode))).toEqual(new Set(['CSE']));
    expect((await hod.get(`/students?departmentId=${c.departments.ECE.id}`)).body.data).toEqual([]);

    const cse = await c.offering({ department: 'CSE' });
    const ece = await c.offering({ department: 'ECE' });
    await hod.get(`/course-offerings/${cse.id}`).expect(200);
    await hod.get(`/course-offerings/${ece.id}`).expect(404);
    await hod.post('/students', {}).expect(403);

    await assign(first.id).expect(409);
    await assign(second.id).expect(201);
    await hod.get('/students').expect(403);
    const { rows } = await pool.query('SELECT count(*) AS n FROM hod_assignments WHERE end_date IS NULL');
    expect(rows[0].n).toBe(1);
  });

  test('ending an assignment removes access', async () => {
    const person = await c.faculty('ECE');
    const assignment = await created(admin.post('/hod-assignments', { departmentId: c.departments.ECE.id, facultyId: person.id, startDate: addDays(today(), -5) }));
    const hod = await c.as(person);
    await hod.get('/students').expect(200);
    await admin.post(`/hod-assignments/${assignment.id}/end`).expect(200);
    await hod.get('/students').expect(403);
    await admin.post(`/hod-assignments/${assignment.id}/end`).expect(409);
  });

  test('faculty see only offerings they are assigned to', async () => {
    const teacher = await c.faculty('CSE');
    const mine = await c.offering();
    const other = await c.offering();
    const session = await c.as(teacher);
    await session.get(`/course-offerings/${mine.id}`).expect(404);
    const assignments = await created(admin.post(`/course-offerings/${mine.id}/faculty`, { facultyId: teacher.id }));
    await admin.post(`/course-offerings/${mine.id}/faculty`, { facultyId: teacher.id }).expect(409);
    await session.get(`/course-offerings/${mine.id}`).expect(200);
    await session.get(`/course-offerings/${other.id}`).expect(404);
    expect((await session.get('/faculty/me/courses')).body.data.map((o) => o.id)).toEqual([mine.id]);
    await admin.post(`/course-offerings/${mine.id}/faculty/${assignments[0].id}/end`, {}).expect(200);
    await session.get(`/course-offerings/${mine.id}`).expect(404);
  });
});

test('faculty and admins are refused on student-only endpoints, and students on staff ones', async () => {
  const student = await c.as(await c.student());
  const teacher = await c.as(await c.faculty());
  for (const path of ['', '/courses', '/available-offerings', '/timetable', '/external-courses']) {
    await student.get(`/students/me${path}`).expect(200);
    await teacher.get(`/students/me${path}`).expect(403);
    await admin.get(`/students/me${path}`).expect(403);
  }
  for (const path of ['/students', '/students/1', '/faculty', '/courses', '/course-offerings', '/registrations', '/timetables', '/semesters',
    '/external-enrolments', '/faculty/me/courses', '/hod-assignments']) await student.get(path).expect(403);
  await student.post('/registrations', {}).expect(403);
  await student.post('/registrations/1/decision', { approve: true }).expect(403);
});
