const { pool, useDatabase, auditRows } = require('./helpers/app');
const { buildCampus, created, done, at } = require('./helpers/campus');
const { today, addDays } = require('../src/utils/dates');

useDatabase();
let c;
let admin;
beforeAll(async () => {
  c = await buildCampus();
  ({ admin } = c);
});
const code = (res) => res.body.error?.code;
const row = async (id) => (await pool.query('SELECT * FROM course_registrations WHERE id = $1', [id])).rows[0];

describe('registering', () => {
  test('a core course, for the whole semester', async () => {
    const offering = await c.offering({ rules: c.coreRule() });
    const reg = await created(c.register(offering, await c.student()));
    expect(reg).toMatchObject({ status: 'ACTIVE', category: 'CORE', effectiveFrom: c.START, effectiveTo: null });
    expect((await auditRows('REGISTRATION_CREATED')).at(-1).entity_id).toBe(reg.id);
  });

  test('an open elective is for other departments, unless a rule names the department', async () => {
    const offering = await c.offering({ category: 'OPEN_ELECTIVE' });
    const [ece, cse] = [await c.student('ECE'), await c.student('CSE')];
    expect((await (await c.as(ece)).post('/students/me/registrations', { offeringId: offering.id }).expect(201)).body.data)
      .toMatchObject({ category: 'OPEN_ELECTIVE', status: 'ACTIVE' });
    const own = await c.as(cse);
    expect(code(await own.post('/students/me/registrations', { offeringId: offering.id }).expect(409))).toBe('NOT_ELIGIBLE');
    const rules = (extra) => admin.put(`/course-offerings/${offering.id}/eligibility-rules`, { rules: [{ category: 'OPEN_ELECTIVE', ...extra }] });
    await rules({ semesterNo: 3 }).expect(200);
    expect(code(await own.post('/students/me/registrations', { offeringId: offering.id }))).toBe('NOT_ELIGIBLE');
    await rules({ departmentId: c.departments.CSE.id }).expect(200);
    await own.post('/students/me/registrations', { offeringId: offering.id }).expect(201);
  });

  test('NPTEL, and the same course counted differently for different students', async () => {
    const offering = await c.offering({ category: 'NPTEL', rules: [
      { category: 'NPTEL', departmentId: c.departments.CSE.id }, { category: 'MINOR', departmentId: c.departments.ECE.id }] });
    expect(await created(c.register(offering, await c.student('CSE')))).toMatchObject({ category: 'NPTEL' });
    expect(await created(c.register(offering, await c.student('ECE')))).toMatchObject({ category: 'MINOR' });
  });

  test('duplicates are refused, also when sent together', async () => {
    const offering = await c.offering({ rules: c.coreRule() });
    const student = await c.student();
    const results = await Promise.all([1, 2, 3].map(() => c.register(offering, student)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(code(await c.register(offering, student, { exceptionReason: 'please' }))).toBe('DUPLICATE_REGISTRATION');
  });

  test('ineligible students are refused; an admin can make a recorded exception', async () => {
    const offering = await c.offering({ category: 'PROFESSIONAL_ELECTIVE', rules: [{ category: 'PROFESSIONAL_ELECTIVE', programmeId: c.programmes.CSE.id, semesterNo: 5 }] });
    const student = await c.student();
    const refused = await c.register(offering, student).expect(409);
    expect(refused.body.error).toMatchObject({ code: 'NOT_ELIGIBLE', details: { overridable: true } });
    const reg = await created(c.register(offering, student, { exceptionReason: 'Approved by the dean' }));
    expect((await row(reg.id)).exception_reason).toBe('Approved by the dean');
  });

  test('students cannot take core courses or register outside the period', async () => {
    const student = await c.as(await c.student());
    const register = (o) => student.post('/students/me/registrations', { offeringId: o.id });
    const core = await c.offering({ rules: c.coreRule() });
    expect(code(await register(core))).toBe('CORE_COURSE');
    const rules = [{ category: 'MINOR', departmentId: c.departments.CSE.id }];
    const closed = await c.offering({ category: 'MINOR', rules, registrationOpensAt: at(-9), registrationClosesAt: at(-1) });
    expect(code(await register(closed))).toBe('REGISTRATION_CLOSED');
    const soon = await c.offering({ category: 'MINOR', rules, registrationOpensAt: at(1), registrationClosesAt: at(9) });
    expect(code(await register(soon))).toBe('REGISTRATION_CLOSED');
    const open = await c.offering({ category: 'MINOR', rules });
    const listed = (await student.get('/students/me/available-offerings')).body.data.map((o) => o.id);
    expect(listed).toContain(open.id);
    for (const o of [core, closed, soon]) expect(listed).not.toContain(o.id);
    await register(open).expect(201);
  });
});

describe('seats', () => {
  test('ten students compete for the last seat: exactly one gets it', async () => {
    const offering = await c.offering({ category: 'OPEN_ELECTIVE', capacity: 1 });
    const students = [];
    for (let i = 0; i < 10; i += 1) students.push(await c.as(await c.student('ECE')));
    const results = await Promise.all(students.map((s) => s.post('/students/me/registrations', { offeringId: offering.id })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => code(r) === 'CAPACITY_FULL')).toHaveLength(9);
    const { rows } = await pool.query(`SELECT count(*) AS n FROM course_registrations WHERE offering_id = $1`, [offering.id]);
    expect(rows[0].n).toBe(1);
  });

  test('a pending request holds a seat; nobody can exceed capacity', async () => {
    const offering = await c.offering({ category: 'OPEN_ELECTIVE', capacity: 1, requiresApproval: true });
    const student = await c.as(await c.student('ECE'));
    expect((await student.post('/students/me/registrations', { offeringId: offering.id })).body.data.status).toBe('PENDING');
    expect(code(await c.register(offering, await c.student('ECE'), { exceptionReason: 'VIP' }))).toBe('CAPACITY_FULL');
    await admin.patch(`/course-offerings/${offering.id}`, { capacity: 2 }).expect(200);
    await c.register(offering, await c.student('ECE')).expect(201);
    expect(code(await admin.patch(`/course-offerings/${offering.id}`, { capacity: 1 }))).toBe('CAPACITY_IN_USE');
    expect(code(await admin.patch(`/course-offerings/${offering.id}`, { status: 'CANCELLED' }))).toBe('OFFERING_IN_USE');
  });
});

describe('bulk', () => {
  test('the preview shows problems and saves nothing; saving is all or nothing', async () => {
    const batch = await created(admin.post('/batches', { programmeId: c.programmes.CSE.id, admissionYear: 2022, name: 'CSE 2022' }));
    const students = [];
    for (let i = 0; i < 3; i += 1) students.push(await c.student('CSE', { batchId: batch.id }));
    const offering = await c.offering({ capacity: 2, rules: [{ category: 'CORE', batchId: batch.id }] });
    const bulk = (extra) => admin.post('/registrations/bulk', { offeringId: offering.id, ...extra });
    const count = async () => (await pool.query('SELECT count(*) AS n FROM course_registrations WHERE offering_id = $1', [offering.id])).rows[0].n;

    const preview = await done(bulk({ dryRun: true }));
    expect(preview).toMatchObject({ seatsLeft: 2 });
    expect(preview.students.map((s) => s.problem?.code ?? null)).toEqual([null, null, 'CAPACITY_FULL']);
    expect(await count()).toBe(0);
    const failed = await bulk({ studentIds: students.map((s) => s.id) }).expect(409);
    expect(failed.body.error.details).toMatchObject([{ studentId: students[2].id, code: 'CAPACITY_FULL' }]);
    expect(await count()).toBe(0);
    expect(await done(bulk({ studentIds: students.slice(0, 2).map((s) => s.id) }))).toEqual({ registered: 2 });
    expect((await done(bulk({ dryRun: true }))).students.map((s) => s.id)).toEqual([students[2].id]);
    await bulk({}).expect(400);
  });
});

describe('approval', () => {
  test('only assigned faculty or an admin decide, once', async () => {
    const offering = await c.offering({ category: 'OPEN_ELECTIVE', requiresApproval: true });
    const [assigned, stranger] = [await c.faculty(), await c.faculty()];
    await admin.post(`/course-offerings/${offering.id}/faculty`, { facultyId: assigned.id }).expect(201);
    const request = async () => (await (await c.as(await c.student('ECE'))).post('/students/me/registrations', { offeringId: offering.id })).body.data;
    const [first, second] = [await request(), await request()];
    const decide = (session, reg, body) => session.post(`/registrations/${reg.id}/decision`, body);
    const [teacher, other] = [await c.as(assigned), await c.as(stranger)];
    await decide(other, first, { approve: true }).expect(404);
    expect((await done(decide(teacher, first, { approve: true })))).toMatchObject({ status: 'ACTIVE', effectiveFrom: c.START });
    await decide(teacher, first, { approve: true }).expect(409);
    await decide(teacher, second, { approve: false }).expect(400);
    expect(await done(decide(teacher, second, { approve: false, note: 'Missing prerequisite' }))).toMatchObject({ status: 'REJECTED', decisionNote: 'Missing prerequisite' });
    expect((await teacher.get('/registrations')).body.data.map((r) => r.offeringId)).toEqual([offering.id, offering.id]);
    expect((await other.get('/registrations')).body.data).toEqual([]);
  });
});

describe('withdrawal and finalisation', () => {
  test('withdrawal keeps the history, and the student can return without overlapping dates', async () => {
    const offering = await c.offering({ rules: c.coreRule() });
    const student = await c.student();
    const reg = await created(c.register(offering, student));
    const withdraw = (body) => admin.post(`/registrations/${reg.id}/withdraw`, body);
    await withdraw({}).expect(400);
    await withdraw({ reason: 'x', effectiveDate: addDays(today(), 1) }).expect(400);
    const left = addDays(today(), -7);
    expect(await done(withdraw({ reason: 'Changed branch', effectiveDate: left }))).toMatchObject({ status: 'WITHDRAWN', effectiveTo: left });
    await withdraw({ reason: 'again' }).expect(409);
    expect(code(await c.register(offering, student, { effectiveFrom: addDays(left, -1) }))).toBe('DATES_OVERLAP');
    expect(await created(c.register(offering, student))).toMatchObject({ status: 'ACTIVE', effectiveFrom: left });
    expect((await admin.get(`/registrations?offeringId=${offering.id}`)).body.meta.total).toBe(2);
  });

  test('students drop electives, not core courses or other people’s', async () => {
    const elective = await c.offering({ category: 'OPEN_ELECTIVE' });
    const core = await c.offering({ department: 'ECE', rules: c.coreRule('ECE') });
    const profile = await c.student('ECE');
    const [student, other] = [await c.as(profile), await c.as(await c.student('ECE'))];
    const reg = (await student.post('/students/me/registrations', { offeringId: elective.id })).body.data;
    const coreReg = await created(c.register(core, profile));
    const drop = (session, r) => session.post(`/students/me/registrations/${r.id}/drop`);
    await drop(other, reg).expect(404);
    await drop(student, coreReg).expect(403);
    expect(await done(drop(student, reg))).toMatchObject({ status: 'WITHDRAWN' });
    expect((await student.get('/students/me/courses')).body.data.map((r) => r.status).sort()).toEqual(['ACTIVE', 'WITHDRAWN']);
  });

  test('after finalisation only an admin with a reason can change anything', async () => {
    const offering = await c.offering({ category: 'OPEN_ELECTIVE', requiresApproval: true });
    const [profile, late] = [await c.student('ECE'), await c.student('ECE')];
    const student = await c.as(profile);
    const reg = (await student.post('/students/me/registrations', { offeringId: offering.id })).body.data;
    const finalize = () => admin.post('/registrations/finalize', { offeringIds: [offering.id] });
    expect(code(await finalize().expect(409))).toBe('CANNOT_FINALIZE');
    await admin.post(`/registrations/${reg.id}/decision`, { approve: true }).expect(200);
    expect(await done(finalize())).toEqual({ finalized: 1, alreadyFinalized: 0 });
    expect(await done(finalize())).toEqual({ finalized: 0, alreadyFinalized: 1 });

    await student.post(`/students/me/registrations/${reg.id}/drop`).expect(409);
    expect(code(await c.register(offering, late))).toBe('FINALIZED');
    const joined = await created(c.register(offering, late, { exceptionReason: 'Late admission' }));
    expect(joined).toMatchObject({ status: 'ACTIVE', effectiveFrom: today(), exceptionReason: 'Late admission' });
    const change = (body) => admin.patch(`/registrations/${joined.id}`, body);
    expect(code(await change({ effectiveFrom: c.START }))).toBe('FINALIZED');
    expect(await done(change({ effectiveFrom: c.START, exceptionReason: 'Attended from day one' }))).toMatchObject({ effectiveFrom: c.START });
    expect((await auditRows('REGISTRATION_UPDATED')).at(-1)).toMatchObject({ reason: 'Attended from day one', old_value: { effectiveFrom: today() } });
  });
});

test('an HOD sees their own students in other departments’ courses, but not everyone there', async () => {
  const hodPerson = await c.faculty('ECE');
  await admin.post('/hod-assignments', { departmentId: c.departments.ECE.id, facultyId: hodPerson.id }).expect(201);
  const both = [{ category: 'MINOR', departmentId: c.departments.ECE.id }, { category: 'CORE', departmentId: c.departments.CSE.id }];
  const offering = await c.offering({ department: 'CSE', rules: both });
  const [ece, cse] = [await c.student('ECE'), await c.student('CSE')];
  await c.register(offering, ece).expect(201);
  await c.register(offering, cse).expect(201);
  const hod = await c.as(hodPerson);
  const seen = (await hod.get(`/registrations?offeringId=${offering.id}`)).body.data;
  expect(seen.map((r) => r.rollNumber)).toEqual([ece.rollNumber]);
});
