const { useDatabase, pool } = require('./helpers/app');
const { buildCampus, created, done } = require('./helpers/campus');
const { today, addDays } = require('../src/utils/dates');

useDatabase();
let c;
let admin;
let theory;
let room;
const tables = {};
beforeAll(async () => {
  c = await buildCampus();
  ({ admin } = c);
  theory = (await admin.get('/class-types')).body.data.find((t) => t.code === 'THEORY');
  room = await created(admin.post('/classrooms', { code: 'R1' }));
  for (const d of ['CSE', 'ECE']) {
    tables[d] = await created(admin.post('/timetables', { semesterId: c.semester.id, departmentId: c.departments[d].id }));
  }
});
const slot = (offering, weekday, startTime, endTime, extra = {}) => ({ offeringId: offering.id, classTypeId: theory.id, weekday, startTime, endTime, ...extra });
const add = (d, body) => admin.post(`/timetables/${tables[d].id}/slots`, body);
const types = (timetable) => timetable.conflicts.map((x) => x.type).sort();

test('conflicts are listed in a draft and block publishing until fixed', async () => {
  const [a, b, elsewhere] = [await c.offering(), await c.offering(), await c.offering({ department: 'ECE' })];
  const teacher = await c.faculty();
  for (const o of [a, b]) await admin.post(`/course-offerings/${o.id}/faculty`, { facultyId: teacher.id }).expect(201);

  expect((await admin.post(`/timetables/${tables.CSE.id}/publish`)).body.error.code).toBe('EMPTY_TIMETABLE');
  await add('CSE', slot(a, 1, '10:00', '09:00')).expect(400);
  await add('CSE', slot(a, 6, '09:00', '10:00')).expect(400); // Saturday is not a working day
  await add('CSE', slot(elsewhere, 1, '09:00', '10:00')).expect(400);
  await add('CSE', slot(a, 1, '09:00', '10:00', { facultyId: (await c.faculty()).id })).expect(400);

  await add('CSE', slot(a, 1, '09:00', '10:00', { classroomId: room.id })).expect(201);
  let table = await created(add('CSE', slot(b, 1, '09:30', '10:30', { classroomId: room.id })));
  expect(types(table)).toEqual(['CLASSROOM', 'FACULTY']);
  table = await created(add('CSE', slot(a, 1, '09:15', '09:45')));
  expect(types(table)).toContain('OFFERING');
  const refused = await admin.post(`/timetables/${table.id}/publish`).expect(409);
  expect(refused.body.error).toMatchObject({ code: 'TIMETABLE_CONFLICT' });

  const extra = table.slots.find((s) => s.startTime === '09:15');
  await admin.post(`/timetables/${table.id}/slots/${extra.id}/remove`, {}).expect(200);
  const moved = table.slots.find((s) => s.startTime === '09:30');
  // Back to back is not a conflict.
  table = await done(admin.patch(`/timetables/${table.id}/slots/${moved.id}`, { startTime: '10:00', endTime: '11:00' }));
  expect(table.conflicts).toEqual([]);
  expect((await done(admin.post(`/timetables/${table.id}/publish`))).status).toBe('PUBLISHED');
  await admin.post(`/timetables/${table.id}/publish`).expect(409);

  // Another department now conflicts with the published room.
  expect(types(await created(add('ECE', slot(elsewhere, 1, '09:00', '10:00', { classroomId: room.id }))))).toEqual(['CLASSROOM']);
  await admin.post(`/timetables/${tables.ECE.id}/publish`).expect(409);

  const mine = (await (await c.as(teacher)).get('/faculty/me/timetable')).body.data;
  expect(mine.slots.map((s) => [s.weekday, s.startTime, s.courseCode])).toEqual([[1, '09:00', a.courseCode], [1, '10:00', b.courseCode]]);
});

test('a published change keeps the past and must not add a conflict', async () => {
  const offering = await c.offering();
  const other = await c.offering();
  await add('CSE', slot(other, 2, '09:00', '10:00', { classroomId: room.id })).expect(201);
  await add('CSE', slot(offering, 2, '09:30', '10:30', { classroomId: room.id })).expect(409); // published: refused at once
  const table = await created(add('CSE', slot(offering, 2, '11:00', '12:00')));
  const { id } = table.slots.find((s) => s.offeringId === offering.id);
  const changeFrom = addDays(today(), 3);
  await admin.patch(`/timetables/${table.id}/slots/${id}`, { startTime: '09:30', endTime: '10:30', classroomId: room.id, changeFrom }).expect(409);
  const after = await done(admin.patch(`/timetables/${table.id}/slots/${id}`, { startTime: '14:00', endTime: '15:00', changeFrom }));
  expect(after.slots.filter((s) => s.offeringId === offering.id).map((s) => [s.startTime, s.effectiveFrom, s.effectiveTo]))
    .toEqual([['11:00', c.START, changeFrom], ['14:00', changeFrom, null]]);
  const { rows } = await pool.query(`SELECT old_value, new_value FROM audit_logs WHERE action = 'TIMETABLE_SLOT_UPDATED' ORDER BY id DESC LIMIT 1`);
  expect(rows[0]).toMatchObject({ old_value: { startTime: '11:00' }, new_value: { startTime: '14:00', from: changeFrom } });
});

test('two edits at the same moment cannot both take the same room', async () => {
  const [a, b] = [await c.offering(), await c.offering()];
  const results = await Promise.all([a, b].map((o) => add('CSE', slot(o, 3, '09:00', '10:00', { classroomId: room.id }))));
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
});

test('a student conflict blocks self-registration; an admin can override it', async () => {
  const rules = [{ category: 'MINOR', departmentId: c.departments.CSE.id }];
  const [held, wanted, free] = [await c.offering({ rules: c.coreRule() }), await c.offering({ category: 'MINOR', rules }), await c.offering({ category: 'MINOR', rules })];
  for (const [o, start, end] of [[held, '09:00', '10:00'], [wanted, '09:00', '10:00'], [free, '10:00', '11:00']]) await add('CSE', slot(o, 4, start, end)).expect(201);
  const profile = await c.student();
  await c.register(held, profile).expect(201);
  const student = await c.as(profile);
  const listed = (await student.get('/students/me/available-offerings')).body.data;
  expect(listed.find((o) => o.id === wanted.id).conflictsWith).toEqual([held.courseCode]);
  expect(listed.find((o) => o.id === free.id).conflictsWith).toEqual([]);
  const refused = await student.post('/students/me/registrations', { offeringId: wanted.id }).expect(409);
  expect(refused.body.error).toMatchObject({ code: 'TIMETABLE_CONFLICT', details: { overridable: false } });
  await student.post('/students/me/registrations', { offeringId: free.id }).expect(201);
  expect((await c.register(wanted, profile)).body.error.code).toBe('TIMETABLE_CONFLICT');
  await c.register(wanted, profile, { exceptionReason: 'Alternate weeks' }).expect(201);

  const table = await done(admin.get(`/timetables/${tables.CSE.id}`));
  expect(table.conflicts).toEqual([expect.objectContaining({ type: 'STUDENTS', blocking: false })]);
  expect((await student.get('/students/me/timetable')).body.data.slots.map((s) => s.courseCode).sort())
    .toEqual([held, wanted, free].map((o) => o.courseCode).sort());
});

test('an HOD sees only their department’s timetable', async () => {
  const person = await c.faculty('ECE');
  await admin.post('/hod-assignments', { departmentId: c.departments.ECE.id, facultyId: person.id }).expect(201);
  const hod = await c.as(person);
  expect((await hod.get('/timetables')).body.data.map((t) => t.departmentCode)).toEqual(['ECE']);
  await hod.get(`/timetables/${tables.ECE.id}`).expect(200);
  await hod.get(`/timetables/${tables.CSE.id}`).expect(403);
  await hod.post(`/timetables/${tables.ECE.id}/publish`).expect(403);
});
