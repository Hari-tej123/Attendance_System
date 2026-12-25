const { pool, auditRows, useDatabase } = require('./helpers/app');
const { buildCampus, created, done } = require('./helpers/campus');
const { prepare, classroom, hold } = require('./helpers/classroom');
const alerts = require('../src/services/alertService');
const requests = require('../src/services/requestService');
const { today, addDays } = require('../src/utils/dates');

useDatabase();
const code = (res) => res.body.error?.code;
const OWN = '/students/me/attendance-requests';
const PDF = Buffer.from('%PDF-1.4 demo');
let c;
let admin;
let room; // taught by `teacher`, three CSE students
let student;
let other;
let hod;
let hour = 0;
const recordOf = async (session, person) => (await pool.query(
  'SELECT id, status, marked_by FROM attendance_records WHERE session_id = $1 AND student_id = $2', [session.id, person.id])).rows[0];
/** A class two days ago in which everyone was absent, each time in a new slot. */
const absentClass = (r = room) => {
  hour += 1;
  return hold(c, r, 'AAA', { classDate: addDays(today(), -2 - Math.floor(hour / 14)), startTime: `${String(6 + (hour % 14)).padStart(2, '0')}:00`, endTime: `${String(6 + (hour % 14)).padStart(2, '0')}:50` });
};
const ask = (session, extra = {}, who = student) => who.post(OWN, { sessionId: session.id, requestedStatus: 'PRESENT', reason: 'I was there', ...extra });
const review = (who, id, decision, note = 'Checked') => who.patch(`/attendance-requests/${id}/review`, { decision, note });
const notesOf = async (person, type) => (await pool.query(
  'SELECT title, body, link, email_status FROM notifications WHERE user_id = $1 AND type = $2 ORDER BY id', [person.userId, type])).rows;

beforeAll(async () => {
  c = await buildCampus();
  ({ admin } = c);
  await prepare(c);
  room = await classroom(c, 'CSE', ['CSE', 'CSE', 'CSE']);
  student = await c.as(room.students[0]);
  other = await c.as(room.students[1]);
  const head = await c.faculty('CSE');
  await admin.post('/hod-assignments', { departmentId: c.departments.CSE.id, facultyId: head.id }).expect(201);
  c.head = head;
  hod = await c.as(head);
}, 60000);

describe('the request', () => {
  test('goes to the faculty of the course, and approval corrects the record with an audit entry', async () => {
    const session = await absentClass();
    const before = (await done(student.get('/students/me/attendance'))).find((x) => x.offeringId === room.offering.id);
    const request = await created(ask(session));
    expect(request).toMatchObject({ status: 'PENDING', existingStatus: 'ABSENT', requestedStatus: 'PRESENT', can: { cancel: true, escalate: false } });
    expect((await recordOf(session, room.students[0])).status).toBe('ABSENT');
    expect(await notesOf(room.person, 'REQUEST_RECEIVED')).toEqual([expect.objectContaining({ link: `#/requests/${request.id}`, email_status: 'NONE' })]);
    expect((await room.teacher.get('/attendance-requests?waiting=true')).body.data.map((r) => r.id)).toEqual([request.id]);

    const decided = await done(review(room.teacher, request.id, 'APPROVED', 'Seen in class'));
    expect(decided).toMatchObject({ status: 'APPROVED', decisionNote: 'Seen in class', currentStatus: 'PRESENT', can: { review: false } });
    const [entry] = (await auditRows('ATTENDANCE_RECORD_UPDATED')).filter((r) => r.new_value.sessionId === session.id);
    expect(entry).toMatchObject({
      actor_id: room.person.userId, reason: `Correction request ${request.id}: Seen in class`,
      old_value: { status: 'ABSENT' }, new_value: { status: 'PRESENT', studentId: room.students[0].id },
    });
    const after = (await done(student.get('/students/me/attendance'))).find((x) => x.offeringId === room.offering.id);
    expect([after.attended - before.attended, after.total - before.total]).toEqual([1, 0]);
    expect((await done(student.get(`${OWN}/${request.id}`))).history.map((x) => [x.fromStatus, x.toStatus])).toEqual([[null, 'PENDING'], ['PENDING', 'APPROVED']]);
    expect(await notesOf(room.students[0], 'REQUEST_DECIDED')).toHaveLength(1);
    expect(code(await review(room.teacher, request.id, 'REJECTED'))).toBe('REQUEST_CLOSED');
  });

  test('approval works on a locked class', async () => {
    const session = await absentClass();
    const request = await created(ask(session));
    await done(admin.post(`/attendance/sessions/${session.id}/lock`));
    await done(review(room.teacher, request.id, 'APPROVED'));
    expect((await recordOf(session, room.students[0])).status).toBe('PRESENT');
  });

  test('a failure while approving changes nothing', async () => {
    const session = await absentClass();
    const request = await created(ask(session));
    await pool.query(`CREATE FUNCTION boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$;
      CREATE TRIGGER boom BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION boom()`);
    const count = (await auditRows('ATTENDANCE_RECORD_UPDATED')).length;
    try {
      await review(room.teacher, request.id, 'APPROVED').expect(500);
    } finally {
      await pool.query('DROP TRIGGER boom ON notifications; DROP FUNCTION boom()');
    }
    expect((await recordOf(session, room.students[0])).status).toBe('ABSENT');
    expect((await auditRows('ATTENDANCE_RECORD_UPDATED')).length).toBe(count);
    expect((await done(room.teacher.get(`/attendance-requests/${request.id}`))).status).toBe('PENDING');
  });

  test('two reviewers at once: one decision counts', async () => {
    const request = await created(ask(await absentClass()));
    const answers = await Promise.all([review(room.teacher, request.id, 'APPROVED'), review(admin, request.id, 'REJECTED')]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await done(room.teacher.get(`/attendance-requests/${request.id}`))).history).toHaveLength(2);
  });

  test('rules: one open request, a real change, in time, and a class that counts', async () => {
    const session = await absentClass();
    expect(code(await ask(session, { requestedStatus: 'ABSENT' }))).toBe('VALIDATION_ERROR');
    const both = await Promise.all([ask(session), ask(session)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const { id } = both.find((r) => r.status === 201).body.data;
    expect((await done(student.post(`${OWN}/${id}/cancel`))).status).toBe('CANCELLED');
    expect(code(await student.post(`${OWN}/${id}/cancel`))).toBe('REQUEST_CLOSED');
    const again = await created(ask(session)); // after withdrawing it, the student may ask again
    await done(admin.post(`/attendance/sessions/${session.id}/cancel`, { reason: 'Error' }));
    expect(code(await review(room.teacher, again.id, 'APPROVED'))).toBe('SESSION_CANCELLED');
    await done(review(room.teacher, again.id, 'REJECTED'));

    const late = await absentClass();
    await pool.query("UPDATE attendance_sessions SET submitted_at = now() - interval '8 days' WHERE id = $1", [late.id]);
    expect(code(await ask(late))).toBe('REQUEST_TOO_LATE');
    const row = (await done(student.get(`/students/me/attendance/history?offeringId=${room.offering.id}&pageSize=100`))).find((r) => r.sessionId === late.id);
    expect(row).toMatchObject({ canRequest: false, requestId: null });
    expect(code(await ask({ id: 999999 }))).toBe('NOT_FOUND');
  });
});

describe('access', () => {
  test('students see only their own requests, staff only those of their courses', async () => {
    const elsewhere = await classroom(c, 'ECE', ['ECE', 'ECE', 'ECE']);
    const session = await absentClass();
    const request = await created(ask(session));
    expect((await other.get(`${OWN}/${request.id}`)).status).toBe(404);
    expect((await other.post(`${OWN}/${request.id}/cancel`)).status).toBe(404);
    expect((await other.get(OWN)).body.data.map((r) => r.id)).not.toContain(request.id);
    expect((await student.get('/attendance-requests')).status).toBe(403);
    expect((await student.get(`/attendance-requests/${request.id}`)).status).toBe(403);
    expect((await review(student, request.id, 'APPROVED')).status).toBe(403);
    expect((await elsewhere.teacher.get(`/attendance-requests/${request.id}`)).status).toBe(404);
    expect((await review(elsewhere.teacher, request.id, 'APPROVED')).status).toBe(404);
    expect((await elsewhere.teacher.get('/attendance-requests')).body.meta.total).toBe(0);
    expect((await room.teacher.post(OWN, { sessionId: session.id, requestedStatus: 'PRESENT', reason: 'x' })).status).toBe(403);
    // The HOD can follow it, but decides only once it is escalated.
    expect((await done(hod.get(`/attendance-requests/${request.id}`))).can.review).toBe(false);
    expect(code(await review(hod, request.id, 'APPROVED'))).toBe('NOT_REVIEWER');
    await done(review(room.teacher, request.id, 'REJECTED'));
  });

  test('documents: only PDF, JPG and PNG, always a download, only for those concerned', async () => {
    const session = await absentClass();
    const { agent } = student;
    const token = (await student.get('/auth/csrf')).body.data.csrfToken;
    const send = (content, name) => agent.post(`/api/v1${OWN}`).set('X-CSRF-Token', token)
      .field('sessionId', session.id).field('requestedStatus', 'ON_DUTY').field('reason', 'Sports meet').attach('file', content, name);
    expect(code(await send(Buffer.from('<script>alert(1)</script>'), 'letter.pdf'))).toBe('VALIDATION_ERROR');
    expect((await send(Buffer.alloc(2 * 1024 * 1024 + 1), 'big.pdf')).status).toBe(413);
    const request = await created(send(PDF, 'पत्र "1".pdf'));
    expect(request.documentName).toBe('पत्र _1_.pdf');
    for (const res of [await student.get(`${OWN}/${request.id}/document`), await room.teacher.get(`/attendance-requests/${request.id}/document`)]) {
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toMatch(/^attachment/);
      expect(res.body.toString()).toBe(PDF.toString());
    }
    expect((await other.get(`${OWN}/${request.id}/document`)).status).toBe(404);
    await done(review(room.teacher, request.id, 'APPROVED'));
    expect((await recordOf(session, room.students[0])).status).toBe('ON_DUTY');
  });
});

describe('escalation', () => {
  test('faculty pass a request on, and then only the HOD decides', async () => {
    const request = await created(ask(await absentClass()));
    expect((await done(room.teacher.post(`/attendance-requests/${request.id}/escalate`, { note: 'Please check' }))).status).toBe('ESCALATED');
    expect(await notesOf(c.head, 'REQUEST_ESCALATED')).toHaveLength(1);
    expect((await hod.get('/attendance-requests?waiting=true')).body.data.map((r) => r.id)).toEqual([request.id]);
    expect((await room.teacher.get('/attendance-requests?waiting=true')).body.data.map((r) => r.id)).not.toContain(request.id);
    expect(code(await review(room.teacher, request.id, 'APPROVED'))).toBe('NOT_REVIEWER');
    await done(review(hod, request.id, 'REJECTED'));
    expect(code(await student.post(`${OWN}/${request.id}/escalate`, { note: 'Again' }))).toBe('ALREADY_ESCALATED');
  });

  test('a student can escalate a rejection once', async () => {
    const session = await absentClass();
    const request = await created(ask(session));
    expect(code(await student.post(`${OWN}/${request.id}/escalate`, { note: 'Now' }))).toBe('NOT_REJECTED');
    await done(review(room.teacher, request.id, 'REJECTED'));
    expect(code(await ask(session))).toBe('REQUEST_REJECTED');
    expect((await done(student.get(`${OWN}/${request.id}`))).can.escalate).toBe(true);
    await done(student.post(`${OWN}/${request.id}/escalate`, { note: 'I have proof' }));
    await done(review(hod, request.id, 'APPROVED'));
    expect((await recordOf(session, room.students[0])).status).toBe('PRESENT');
    expect((await done(student.get(`${OWN}/${request.id}`))).history.map((x) => x.toStatus)).toEqual(['PENDING', 'REJECTED', 'ESCALATED', 'APPROVED']);
  });

  test('undecided requests escalate by themselves, once', async () => {
    const [old, fresh] = [await created(ask(await absentClass())), await created(ask(await absentClass()))];
    await pool.query("UPDATE attendance_requests SET created_at = now() - interval '4 days' WHERE id = $1", [old.id]);
    const counts = await Promise.all([requests.escalateOverdue(), requests.escalateOverdue()]);
    expect(counts[0] + counts[1]).toBe(1);
    const view = await done(student.get(`${OWN}/${old.id}`));
    expect(view.history.at(-1)).toMatchObject({ toStatus: 'ESCALATED', actorName: null, note: 'Not decided in time' });
    expect((await done(student.get(`${OWN}/${fresh.id}`))).status).toBe('PENDING');
  });

  test('an administrator decides when the HOD teaches the course', async () => {
    const own = await classroom(c, 'CSE', ['CSE', 'CSE', 'CSE'], { person: c.head });
    const pupil = await c.as(own.students[0]);
    const request = await created(ask(await absentClass(own), {}, pupil));
    await done(hod.post(`/attendance-requests/${request.id}/escalate`, { note: 'Over to the administrator' }));
    expect(code(await review(hod, request.id, 'APPROVED'))).toBe('NOT_REVIEWER');
    expect((await hod.get('/attendance-requests?waiting=true')).body.data.map((r) => r.id)).not.toContain(request.id);
    expect((await admin.get('/attendance-requests?waiting=true')).body.data.map((r) => r.id)).toEqual([request.id]);
    await done(review(admin, request.id, 'APPROVED'));
  });
});

describe('notifications', () => {
  test('students learn how they were marked, and see only their own notifications', async () => {
    const session = await absentClass();
    const { data } = (await student.get('/notifications?pageSize=100')).body;
    const mine = data.find((n) => n.type === 'ATTENDANCE_SUBMITTED');
    expect(mine).toMatchObject({ title: `${session.courseCode}: marked absent`, readAt: null });
    const { unread } = await done(student.get('/notifications/unread-count'));
    expect((await other.post(`/notifications/${mine.id}/read`)).status).toBe(404);
    expect((await done(student.post(`/notifications/${mine.id}/read`))).unread).toBe(unread - 1);
    expect((await done(student.post('/notifications/read-all'))).unread).toBe(0);
    expect((await done(other.get('/notifications/unread-count'))).unread).toBeGreaterThan(0);
  });

  test('low attendance is reported once per drop, from the minimum number of classes', async () => {
    const small = await classroom(c, 'CSE', ['CSE', 'CSE', 'CSE']);
    const low = () => notesOf(small.students[0], 'LOW_ATTENDANCE');
    const sessions = [];
    for (let day = 1; day <= 4; day += 1) sessions.push(await hold(c, small, 'APP', { classDate: addDays(today(), -day) }));
    expect(await low()).toEqual([]);
    await hold(c, small, 'APP', { classDate: addDays(today(), -5) });
    expect(await low()).toEqual([expect.objectContaining({ body: expect.stringContaining('is 0%. 75% is required') })]);
    await hold(c, small, 'APP', { classDate: addDays(today(), -6) });
    await alerts.checkAll();
    expect(await low()).toHaveLength(1);
    expect(await notesOf(small.students[1], 'LOW_ATTENDANCE')).toEqual([]);
    // Back above the level, then below again: a new drop.
    const records = (await pool.query('SELECT id FROM attendance_records WHERE student_id = $1 ORDER BY id', [small.students[0].id])).rows;
    for (const { id } of records) await done(admin.patch(`/attendance/records/${id}`, { status: 'PRESENT', reason: 'Wrong list' }));
    expect(await low()).toHaveLength(1);
    for (const { id } of records.slice(0, 3)) await done(admin.patch(`/attendance/records/${id}`, { status: 'ABSENT', reason: 'Right list' }));
    const after = await low();
    expect(after).toHaveLength(2); // when it fell to 4 of 6, and not again at 3 of 6
    expect(after[1].body).toMatch(/66\.66%/);
  });
});
