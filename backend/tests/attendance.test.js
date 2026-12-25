const { pool, useDatabase, auditRows } = require('./helpers/app');
const { buildCampus, created, done } = require('./helpers/campus');
const { today, addDays } = require('../src/utils/dates');

useDatabase();
let c;
let admin;
let theory;
beforeAll(async () => {
  c = await buildCampus();
  ({ admin } = c);
  theory = (await admin.get('/class-types')).body.data.find((t) => t.code === 'THEORY').id;
  // Every weekday works, so the tests pass on any day of the week.
  await admin.patch(`/semesters/${c.semester.id}`, { workingWeekdays: [1, 2, 3, 4, 5, 6, 7] }).expect(200);
});

const code = (res) => res.body.error?.code;
const countRecords = async (sessionId) =>
  (await pool.query('SELECT count(*) AS n FROM attendance_records WHERE session_id = $1', [sessionId])).rows[0].n;

/** A finalised offering with an assigned teacher and registered students. */
async function classroom(size = 3, { finalize = true, ...options } = {}) {
  const offering = await c.offering({ rules: c.coreRule(), ...options });
  const person = await c.faculty();
  await admin.post(`/course-offerings/${offering.id}/faculty`, { facultyId: person.id }).expect(201);
  const students = [];
  for (let i = 0; i < size; i += 1) students.push(await c.student());
  if (size) await done(admin.post('/registrations/bulk', { offeringId: offering.id, studentIds: students.map((s) => s.id) }));
  if (finalize) await c.finalize(offering);
  return { offering, person, students, teacher: await c.as(person) };
}
const extra = (offering, props = {}) => ({ offeringId: offering.id, classDate: today(), startTime: '09:00', endTime: '10:00', classTypeId: theory, ...props });
const open = (session, offering, props) => session.post('/attendance/sessions', extra(offering, props));
const marks = (students, statuses = []) => ({ records: students.map((s, i) => ({ studentId: s.id, status: statuses[i] ?? 'PRESENT' })) });
const submit = (session, id, body) => session.post(`/attendance/sessions/${id}/records`, body);

describe('creating a class', () => {
  test('assigned faculty can; others, HODs and students cannot', async () => {
    const { offering, teacher, students } = await classroom();
    const session = await created(open(teacher, offering, { topic: 'Introduction' }));
    expect(session).toMatchObject({ status: 'OPEN', topic: 'Introduction', defaultMark: 'PRESENT', can: { submit: true, edit: false, unlock: false } });

    const stranger = await c.as(await c.faculty());
    await open(stranger, offering, { startTime: '11:00', endTime: '12:00' }).expect(404);
    await stranger.get(`/attendance/sessions/${session.id}`).expect(404);
    await submit(stranger, session.id, marks(students)).expect(404);

    const head = await c.faculty('CSE');
    await admin.post('/hod-assignments', { departmentId: c.departments.CSE.id, facultyId: head.id }).expect(201);
    const hod = await c.as(head);
    expect((await done(hod.get(`/attendance/sessions/${session.id}`))).can).toEqual({ submit: false, edit: false, lock: false, cancel: false, unlock: false });
    expect(code(await submit(hod, session.id, marks(students)).expect(403))).toBe('NOT_ASSIGNED');
    await open(hod, offering, { startTime: '11:00', endTime: '12:00' }).expect(403);

    const student = await c.as(students[0]);
    for (const path of ['', `/${session.id}`, `/${session.id}/roster`, `/${session.id}/records`]) await student.get(`/attendance/sessions${path}`).expect(403);
    await submit(student, session.id, marks(students)).expect(403);
    expect(await countRecords(session.id)).toBe(0);
  });

  test('only after finalisation, on allowed dates, and once per time', async () => {
    const early = await classroom(1, { finalize: false });
    expect(code(await open(early.teacher, early.offering))).toBe('NOT_FINALIZED');

    const { offering, teacher } = await classroom(1);
    await open(teacher, offering, { classDate: addDays(today(), 1) }).expect(400);
    await open(teacher, offering, { endTime: '08:00' }).expect(400);
    await open(teacher, offering, { startTime: undefined }).expect(400);
    await admin.post('/attendance/sessions', extra(offering, { classDate: addDays(c.START, -1) })).expect(400);
    await open(teacher, offering, { classDate: addDays(today(), -7) }).expect(201);
    expect(code(await open(teacher, offering, { classDate: addDays(today(), -8) }))).toBe('BACKDATE_LIMIT');
    await open(admin, offering, { classDate: addDays(today(), -8) }).expect(201);

    const results = await Promise.all([1, 2].map(() => open(teacher, offering)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(code(await open(teacher, offering, { startTime: '09:30', endTime: '10:30' }))).toBe('SESSION_EXISTS');
    await open(teacher, offering, { startTime: '10:00', endTime: '11:00' }).expect(201);
  });

  test('a holiday needs confirmation', async () => {
    const { offering, teacher } = await classroom(1);
    const classDate = addDays(today(), -5);
    const event = await created(admin.post(`/semesters/${c.semester.id}/calendar`, { eventType: 'HOLIDAY', title: 'Festival', startDate: classDate, endDate: classDate }));
    const refused = await open(teacher, offering, { classDate }).expect(409);
    expect(refused.body.error).toMatchObject({ code: 'NOT_A_CLASS_DAY', details: { confirmable: true } });
    expect((await done(teacher.get(`/faculty/me/classes?date=${classDate}`)))).toMatchObject({ notices: ['Festival'], classes: [] });
    await open(teacher, offering, { classDate, confirmDay: true }).expect(201);
    await admin.del(`/calendar-events/${event.id}`).expect(200);
  });

  test('the day view offers scheduled classes, also on a day that follows another weekday', async () => {
    const { offering, teacher } = await classroom(1);
    const table = (await admin.get('/timetables')).body.data[0]
      ?? await created(admin.post('/timetables', { semesterId: c.semester.id, departmentId: c.departments.CSE.id }));
    const day = addDays(today(), -3);
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
    const other = (weekday % 7) + 1;
    for (const [w, start, end] of [[weekday, '09:00', '10:00'], [other, '14:00', '15:00']]) {
      await admin.post(`/timetables/${table.id}/slots`, { offeringId: offering.id, classTypeId: theory, weekday: w, startTime: start, endTime: end }).expect(201);
    }
    const view = async () => (await done(teacher.get(`/faculty/me/classes?date=${day}`))).classes;
    expect(await view()).toEqual([]); // still a draft
    await admin.post(`/timetables/${table.id}/publish`).expect(200);
    const [scheduled, ...rest] = await view();
    expect(rest).toEqual([]);
    expect(scheduled).toMatchObject({ startTime: '09:00', offeringId: offering.id, isFinalized: true, session: null });

    const byTimetable = { offeringId: offering.id, slotId: scheduled.slotId };
    await teacher.post('/attendance/sessions', { ...byTimetable, classDate: addDays(day, 1) }).expect(400);
    await teacher.post('/attendance/sessions', { ...byTimetable, classDate: day, startTime: '10:00' }).expect(400);
    const session = await created(teacher.post('/attendance/sessions', { ...byTimetable, classDate: day }));
    expect(session).toMatchObject({ startTime: '09:00', endTime: '10:00' });
    expect((await view())[0].session.id).toBe(session.id);

    const event = await created(admin.post(`/semesters/${c.semester.id}/calendar`, { eventType: 'WORKING_DAY', title: 'Swap', startDate: day, endDate: day, followsWeekday: other }));
    expect((await view()).map((x) => [x.startTime, x.session?.id ?? null])).toEqual([['09:00', session.id], ['14:00', null]]);
    await admin.del(`/calendar-events/${event.id}`).expect(200);
  });
});

describe('roster', () => {
  test('is made of registrations active on the class date', async () => {
    const { offering, teacher, students } = await classroom(2);
    const [stays, leaves] = students;
    const lateJoiner = await c.student();
    await c.student(); // same batch, not registered
    const past = addDays(today(), -6);
    const { data: regs } = (await admin.get(`/registrations?offeringId=${offering.id}`)).body;
    await admin.post(`/registrations/${regs.find((r) => r.studentId === leaves.id).id}/withdraw`, { reason: 'Left', effectiveDate: addDays(today(), -2) }).expect(200);
    await c.register(offering, lateJoiner, { exceptionReason: 'Late admission' }).expect(201);
    const roster = async (classDate) => {
      const { id } = await created(open(teacher, offering, { classDate }));
      return [id, (await done(teacher.get(`/attendance/sessions/${id}/roster`))).map((s) => s.studentId).sort((a, b) => a - b)];
    };
    const [oldId, before] = await roster(past);
    expect(before).toEqual([stays.id, leaves.id]);
    const [, now] = await roster(today());
    expect(now).toEqual([stays.id, lateJoiner.id]);

    // The withdrawn student is still marked for the earlier class; the late joiner is not absent there.
    await submit(teacher, oldId, marks([stays, leaves])).expect(201);
    const late = await c.as(lateJoiner);
    expect((await done(late.get('/students/me/attendance')))[0]).toMatchObject({ standing: 'NO_CLASSES', percentage: null, total: 0, notRecorded: 0 });
  });
});

describe('submitting', () => {
  test('a full roster is saved once, with its audit entry', async () => {
    const { offering, teacher, students } = await classroom(4);
    const { id } = await created(open(teacher, offering));
    const saved = await created(submit(teacher, id, { ...marks(students, ['PRESENT', 'ABSENT', 'ON_DUTY', 'EXCUSED']), topic: 'Trees' }));
    expect(saved).toMatchObject({ status: 'SUBMITTED', recordCount: 4, attendedCount: 2, topic: 'Trees', isLocked: false, can: { submit: false, edit: true } });
    expect((await done(teacher.get(`/attendance/sessions/${id}/records`))).map((r) => r.status)).toEqual(['PRESENT', 'ABSENT', 'ON_DUTY', 'EXCUSED']);
    expect((await auditRows('ATTENDANCE_SUBMITTED')).at(-1)).toMatchObject({ entity_id: id, new_value: { students: 4, counts: { PRESENT: 1, ABSENT: 1 } } });
    expect(code(await submit(teacher, id, marks(students)).expect(409))).toBe('ALREADY_SUBMITTED');
    expect(await countRecords(id)).toBe(4);
  });

  test('the list must match the roster exactly', async () => {
    const { offering, teacher, students } = await classroom(3);
    const outsider = await c.student();
    const { id } = await created(open(teacher, offering));
    const extraStudent = await submit(teacher, id, marks([...students, outsider])).expect(409);
    expect(extraStudent.body.error).toMatchObject({ code: 'ROSTER_MISMATCH', details: { unexpected: [outsider.id], missing: [] } });
    const incomplete = await submit(teacher, id, marks(students.slice(1))).expect(409);
    expect(incomplete.body.error.details).toEqual({ unexpected: [], missing: [students[0].id] });
    await submit(teacher, id, marks([students[0], ...students])).expect(400);
    await submit(teacher, id, marks(students, ['LATE'])).expect(400);
    expect(await countRecords(id)).toBe(0);
  });

  test('two faculty submitting together: one succeeds, nothing is duplicated', async () => {
    const { offering, teacher, students } = await classroom(20);
    const second = await c.faculty();
    await admin.post(`/course-offerings/${offering.id}/faculty`, { facultyId: second.id }).expect(201);
    const other = await c.as(second);
    const { id } = await created(open(teacher, offering));
    const results = await Promise.all([
      submit(teacher, id, marks(students)), submit(other, id, marks(students, students.map(() => 'ABSENT'))),
      submit(teacher, id, marks(students)), submit(other, id, marks(students)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    const { rows } = await pool.query('SELECT count(*) AS n, count(DISTINCT status) AS kinds FROM attendance_records WHERE session_id = $1', [id]);
    expect(rows[0]).toEqual({ n: 20, kinds: 1 });
  });

  test('a registration change during submission never leaves a wrong roster', async () => {
    const { offering, teacher, students } = await classroom(10);
    const { id } = await created(open(teacher, offering));
    const reg = (await admin.get(`/registrations?offeringId=${offering.id}`)).body.data.find((r) => r.studentId === students[0].id);
    const [submitted, withdrawn] = await Promise.all([
      submit(teacher, id, marks(students)), admin.post(`/registrations/${reg.id}/withdraw`, { reason: 'Left' })]);
    expect(withdrawn.status).toBe(200);
    expect([201, 409]).toContain(submitted.status);
    expect(await countRecords(id)).toBe(submitted.status === 201 ? 10 : 0);
  });

  test('a failure midway through 70 students saves nothing', async () => {
    const { offering, teacher, students } = await classroom(70, { capacity: 80 });
    const { id } = await created(open(teacher, offering));
    const nothingSaved = async () => {
      expect(await countRecords(id)).toBe(0);
      expect((await done(teacher.get(`/attendance/sessions/${id}`))).status).toBe('OPEN');
    };
    // The database refuses the 36th student.
    await pool.query(`ALTER TABLE attendance_records ADD CONSTRAINT test_block CHECK (student_id <> ${students[35].id}) NOT VALID`);
    await submit(teacher, id, marks(students)).expect(500);
    await nothingSaved();
    await pool.query('ALTER TABLE attendance_records DROP CONSTRAINT test_block');
    // All 70 records go in, then the audit entry fails.
    await pool.query(`ALTER TABLE audit_logs ADD CONSTRAINT test_block CHECK (action <> 'ATTENDANCE_SUBMITTED') NOT VALID`);
    await submit(teacher, id, marks(students)).expect(500);
    await nothingSaved();
    await pool.query('ALTER TABLE audit_logs DROP CONSTRAINT test_block');
    await submit(teacher, id, marks(students)).expect(201);
    expect(await countRecords(id)).toBe(70);
  }, 60000);
});

describe('changing submitted attendance', () => {
  let room;
  let id;
  let records;
  const read = async () => done(room.teacher.get(`/attendance/sessions/${id}/records`));
  beforeAll(async () => {
    room = await classroom(3);
    ({ id } = await created(open(room.teacher, room.offering)));
    await submit(room.teacher, id, marks(room.students, ['PRESENT', 'ABSENT', 'PRESENT'])).expect(201);
    records = await read();
  });
  const edit = (session, body, recordId = records[1].recordId) => session.patch(`/attendance/records/${recordId}`, body);

  test('needs a reason, and keeps the old value, new value, user and time', async () => {
    await edit(room.teacher, { status: 'PRESENT' }).expect(400);
    await edit(room.teacher, { status: 'PRESENT', reason: '  ' }).expect(400);
    await edit(await c.as(await c.faculty()), { status: 'PRESENT', reason: 'x' }).expect(404);
    const student = await c.as(room.students[1]);
    await edit(student, { status: 'PRESENT', reason: 'x' }).expect(403);
    expect((await done(student.get('/students/me/attendance')))[0]).toMatchObject({ attended: 0, total: 1, percentage: 0, standing: 'BELOW' });

    expect(await done(edit(room.teacher, { status: 'PRESENT', reason: 'Arrived late' }))).toMatchObject({ status: 'PRESENT' });
    const entry = (await auditRows('ATTENDANCE_RECORD_UPDATED')).at(-1);
    expect(entry).toMatchObject({
      entity_id: records[1].recordId, actor_id: room.person.userId, reason: 'Arrived late',
      old_value: { status: 'ABSENT', studentId: room.students[1].id }, new_value: { status: 'PRESENT' },
    });
    expect(entry.created_at).toBeInstanceOf(Date);
    expect((await done(student.get('/students/me/attendance')))[0]).toMatchObject({ attended: 1, total: 1, percentage: 100, standing: 'GOOD' });
    expect(code(await edit(room.teacher, { status: 'PRESENT', reason: 'again' }))).toBe('NO_CHANGE');
  });

  test('is undone if the audit entry cannot be written', async () => {
    await pool.query(`ALTER TABLE audit_logs ADD CONSTRAINT test_block CHECK (action <> 'ATTENDANCE_RECORD_UPDATED') NOT VALID`);
    await edit(room.teacher, { status: 'ABSENT', reason: 'x' }).expect(500);
    await pool.query('ALTER TABLE audit_logs DROP CONSTRAINT test_block');
    expect((await read())[1].status).toBe('PRESENT');
  });

  test('a backdated registration adds nothing until someone adds the record, with a reason', async () => {
    const joiner = await c.student();
    await c.register(room.offering, joiner, { effectiveFrom: c.START, exceptionReason: 'Attended from day one' }).expect(201);
    expect(await countRecords(id)).toBe(3);
    const session = await c.as(joiner);
    expect((await done(session.get('/students/me/attendance')))[0]).toMatchObject({ total: 0, notRecorded: 1, standing: 'NO_CLASSES' });
    const add = (body) => room.teacher.post(`/attendance/sessions/${id}/missing-records`, body);
    await add({ studentId: joiner.id, status: 'PRESENT' }).expect(400);
    expect(code(await add({ studentId: (await c.student()).id, status: 'PRESENT', reason: 'x' }))).toBe('NOT_ON_ROSTER');
    await add({ studentId: joiner.id, status: 'PRESENT', reason: 'Was in class' }).expect(201);
    expect(code(await add({ studentId: joiner.id, status: 'PRESENT', reason: 'x' }))).toBe('RECORD_EXISTS');
    expect((await auditRows('ATTENDANCE_RECORD_ADDED')).at(-1)).toMatchObject({ reason: 'Was in class', new_value: { status: 'PRESENT', studentId: joiner.id } });
    expect((await done(session.get('/students/me/attendance')))[0]).toMatchObject({ total: 1, notRecorded: 0 });
  });

  test('a backdated withdrawal leaves the record in place', async () => {
    const reg = (await admin.get(`/registrations?offeringId=${room.offering.id}&status=ACTIVE`)).body.data.find((r) => r.studentId === room.students[2].id);
    await admin.post(`/registrations/${reg.id}/withdraw`, { reason: 'Left', effectiveDate: addDays(today(), -10) }).expect(200);
    expect((await read()).find((r) => r.studentId === room.students[2].id)).toMatchObject({ status: 'PRESENT', onRoster: false });
  });

  test('locking stops changes until an administrator unlocks', async () => {
    const path = `/attendance/sessions/${id}`;
    await room.teacher.post(`${path}/lock`).expect(200);
    expect(code(await edit(room.teacher, { status: 'ABSENT', reason: 'x' }))).toBe('SESSION_LOCKED');
    expect(code(await edit(admin, { status: 'ABSENT', reason: 'x' }))).toBe('SESSION_LOCKED');
    expect(code(await room.teacher.post(`${path}/cancel`, { reason: 'x' }))).toBe('SESSION_LOCKED');
    await room.teacher.post(`${path}/unlock`, { reason: 'x' }).expect(403);
    await admin.post(`${path}/unlock`, {}).expect(400);
    expect(await done(admin.post(`${path}/unlock`, { reason: 'Correction' }))).toMatchObject({ isLocked: false, lockedAt: null });
    await edit(room.teacher, { status: 'ABSENT', reason: 'Checked again' }).expect(200);

    // The automatic lock, seven days after submission.
    const { rows } = await pool.query(`SELECT auto_lock_at - now() > interval '167 hours' AS ok FROM attendance_sessions WHERE id = $1`, [id]);
    expect(rows[0].ok).toBe(true);
    await pool.query(`UPDATE attendance_sessions SET auto_lock_at = now() - interval '1 second' WHERE id = $1`, [id]);
    expect(code(await edit(room.teacher, { status: 'PRESENT', reason: 'x' }))).toBe('SESSION_LOCKED');
    await admin.post(`${path}/unlock`, { reason: 'Again' }).expect(200);
  });

  test('a cancelled class keeps its records but does not count, and its time is free again', async () => {
    const student = await c.as(room.students[0]);
    expect((await done(student.get('/students/me/attendance')))[0].total).toBe(1);
    const cancel = (body) => room.teacher.post(`/attendance/sessions/${id}/cancel`, body);
    await cancel({}).expect(400);
    expect(await done(cancel({ reason: 'Teacher was ill' }))).toMatchObject({ status: 'CANCELLED', cancelReason: 'Teacher was ill' });
    await cancel({ reason: 'again' }).expect(409);
    expect((await done(student.get('/students/me/attendance')))[0]).toMatchObject({ total: 0, percentage: null, standing: 'NO_CLASSES' });
    expect(await countRecords(id)).toBe(4);
    await expect(pool.query('DELETE FROM attendance_records WHERE session_id = $1', [id])).rejects.toThrow(/append-only/);
    expect(code(await edit(room.teacher, { status: 'EXCUSED', reason: 'x' }))).toBe('SESSION_CANCELLED');
    await open(room.teacher, room.offering).expect(201);
  });
});

describe('policies', () => {
  test('decide what each status does to the percentage, at once', async () => {
    const policy = await created(admin.post('/attendance-policies', { name: 'Strict', requiredPercent: 80, warningPercent: 90, defaultMark: 'ABSENT' }));
    expect(policy).toMatchObject({ isDefault: false, lockAfterHours: 168, defaultMark: 'ABSENT' });
    const { offering, teacher, students } = await classroom(1, { policyId: policy.id });
    const statuses = ['PRESENT', 'PRESENT', 'PRESENT', 'ON_DUTY', 'EXCUSED', 'ABSENT'];
    for (const [i, status] of statuses.entries()) {
      const { id, defaultMark } = await created(open(teacher, offering, { startTime: `${10 + i}:00`, endTime: `${11 + i}:00` }));
      expect(defaultMark).toBe('ABSENT');
      await submit(teacher, id, marks(students, [status])).expect(201);
    }
    const student = await c.as(students[0]);
    const mine = async () => (await done(student.get('/students/me/attendance')))[0];
    expect(await mine()).toMatchObject({ attended: 4, total: 5, excluded: 1, percentage: 80, standing: 'WARNING', requiredPercent: 80 });
    const change = (body) => admin.patch(`/attendance-policies/${policy.id}`, body);
    await change({ statuses: [{ status: 'ON_DUTY', treatment: 'EXCLUDED', isEnabled: false }] }).expect(200);
    expect(await mine()).toMatchObject({ attended: 3, total: 4, excluded: 2, percentage: 75, standing: 'BELOW' });
    const { id } = await created(open(teacher, offering, { startTime: '18:00', endTime: '19:00' }));
    await submit(teacher, id, marks(students, ['ON_DUTY'])).expect(400); // no longer allowed

    await change({ warningPercent: 70 }).expect(400);
    await admin.post('/attendance-policies', { name: 'Strict' }).expect(409);
    await admin.post('/attendance-policies', { name: 'X', statuses: [{ status: 'PRESENT', treatment: 'EXCLUDED', isEnabled: true }] }).expect(400);
    await teacher.get('/attendance-policies').expect(403);
  });

  test('exactly one default, and closed semesters keep their calculation', async () => {
    const [current] = await done(admin.get('/attendance-policies'));
    expect(current.isDefault).toBe(true);
    await admin.patch(`/attendance-policies/${current.id}`, { isActive: false }).expect(409);
    await admin.patch(`/attendance-policies/${current.id}`, { isDefault: false }).expect(409);
    const next = await created(admin.post('/attendance-policies', { name: 'New default', isDefault: true }));
    const list = await done(admin.get('/attendance-policies'));
    expect(list.filter((p) => p.isDefault).map((p) => p.id)).toEqual([next.id]);

    const { offering, teacher, students } = await classroom(1);
    expect(offering.policyId).toBe(next.id);
    const { id } = await created(open(teacher, offering));
    await admin.patch(`/semesters/${c.semester.id}`, { status: 'CLOSED' }).expect(200);
    expect(code(await submit(teacher, id, marks(students)))).toBe('SEMESTER_CLOSED');
    expect(code(await admin.patch(`/attendance-policies/${next.id}`, { requiredPercent: 60 }))).toBe('POLICY_IN_USE');
    await admin.patch(`/attendance-policies/${next.id}`, { name: 'Renamed' }).expect(200);
    await admin.patch(`/semesters/${c.semester.id}`, { status: 'ACTIVE' }).expect(200);
    expect(code(await admin.patch(`/semesters/${c.semester.id}`, { endDate: addDays(today(), -1) }))).toBe('CLASSES_EXIST');
  });
});

test('lists show only the user’s own offerings', async () => {
  const [a, b] = [await classroom(1), await classroom(1)];
  const mine = await created(open(a.teacher, a.offering));
  await open(b.teacher, b.offering).expect(201);
  const listed = (await a.teacher.get('/attendance/sessions').expect(200)).body;
  expect(listed.data.map((s) => s.id)).toEqual([mine.id]);
  expect((await a.teacher.get(`/attendance/sessions?offeringId=${b.offering.id}`)).body.data).toEqual([]);
  expect((await admin.get(`/attendance/sessions?from=${today()}&to=${today()}&status=OPEN`)).body.meta.total).toBeGreaterThan(1);
});
