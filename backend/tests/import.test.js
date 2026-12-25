const ExcelJS = require('exceljs');
const { pool, useDatabase, browser } = require('./helpers/app');
const { buildCampus, created, done } = require('./helpers/campus');

useDatabase();
let c;
let admin;
beforeAll(async () => {
  c = await buildCampus();
  ({ admin } = c);
});
const upload = (path, content, name = 'data.csv') => admin.post(path).attach('file', Buffer.isBuffer(content) ? content : Buffer.from(content), name);
const count = async (table) => (await pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n;
const HEADER = 'roll_number,full_name,email,department_code,programme_code,admission_year,semester_no,section';

test('students: a dry run saves nothing, an import creates working logins', async () => {
  const csv = `\uFEFF${HEADER}\r\ncs1,"Rao, Venkatesh",cs1@campusattend.example,CSE,BT,2025,3,A\r\n\r\ncs2,Farida Contractor,CS2@campusattend.example,cse,bt,2025,3,\r\n`;
  const before = await count('students');
  expect(await done(upload('/students/import?dryRun=true', csv))).toMatchObject({ totalRows: 2, errors: [], credentials: [] });
  expect(await count('students')).toBe(before);
  const result = await done(upload('/students/import', csv));
  expect(result.credentials.map((x) => x.id)).toEqual(['CS1', 'CS2']);
  expect(await count('students')).toBe(before + 2);
  const [{ email, temporaryPassword }] = result.credentials;
  const login = await (await browser(c.app)).login(email, temporaryPassword).expect(200);
  expect(login.body.data).toMatchObject({ fullName: 'Rao, Venkatesh', roles: ['STUDENT'], mustChangePassword: true });
});

test('every bad row is reported with its line number, and nothing is saved', async () => {
  const before = await count('students');
  const csv = [HEADER,
    'ok1,Ritika Bansal,ok1@campusattend.example,CSE,BT,2025,3,A',
    'cs1,Joel Pinto,new@campusattend.example,CSE,BT,2025,3,A',
    'x3,,not-an-email,CSE,BT,2025,3,A',
    'x4,Surbhi Rastogi,x4@campusattend.example,CSE,BT,1999,3,A',
    'ok1,Irfana Lone,x5@campusattend.example,CSE,BT,2025,3,A',
    'x6,Hitesh Barot,x6@campusattend.example,CSE,BT,2025,9,A'].join('\n');
  for (const query of ['?dryRun=true', '']) {
    const res = await upload(`/students/import${query}`, csv);
    const errors = query ? res.body.data.errors : res.body.error.details;
    expect(res.status).toBe(query ? 200 : 409);
    expect(errors.map((e) => [e.row, e.field])).toEqual([[3, 'roll_number'], [4, 'full_name'], [4, 'email'], [5, 'admission_year'], [6, 'roll_number'], [7, 'semester_no']]);
  }
  expect(await count('students')).toBe(before);
  const { rows } = await pool.query(`SELECT status, total_rows, jsonb_array_length(row_errors) AS n FROM import_jobs ORDER BY id DESC LIMIT 1`);
  expect(rows[0]).toEqual({ status: 'INVALID', total_rows: 6, n: 6 });
});

test('faculty can come from Excel', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Faculty').addRows([['Faculty Code', 'Full Name', 'Email', 'Department Code', 'Designation'],
    ['F1', 'Sudhakar Moharana', { text: 'f1@campusattend.example', hyperlink: 'mailto:f1@campusattend.example' }, 'ECE', 'Professor']]);
  const result = await done(upload('/faculty/import', Buffer.from(await book.xlsx.writeBuffer()), 'faculty.xlsx'));
  expect(result.credentials).toMatchObject([{ id: 'F1', email: 'f1@campusattend.example' }]);
});

test('unreadable files are refused with a reason', async () => {
  const problem = async (content) => (await upload('/students/import', content).expect(400)).body.error;
  expect((await problem('roll_number\nx')).message).toMatch(/Missing column/);
  expect((await problem(`${HEADER},extra\n`)).message).toMatch(/Unknown column/);
  expect((await problem(HEADER)).message).toMatch(/no data rows/);
  expect((await problem(Buffer.from('PK not really a zip'))).code).toBe('UNREADABLE_FILE');
  expect((await problem(Buffer.from([0xff, 0xfe, 0x00]))).code).toBe('UNREADABLE_FILE');
  await upload('/students/import', Buffer.alloc(2 * 1024 * 1024 + 1)).expect(413);
  await admin.post('/students/import').expect(400);
});

describe('registrations', () => {
  const load = (csv, query = '') => upload(`/registrations/import?semesterId=${c.semester.id}${query}`, csv);

  test('follow the same rules as every other registration', async () => {
    const offering = await c.offering({ capacity: 2, rules: c.coreRule() });
    const students = [];
    for (const d of ['CSE', 'CSE', 'CSE', 'ECE']) students.push(await c.student(d));
    const line = (s) => `${s.rollNumber},${offering.courseCode}`;
    const csv = ['roll_number,course_code', ...students.map(line), line(students[0]), 'NOBODY,CS1', ''].join('\n');
    const errors = (await load(csv).expect(409)).body.error.details;
    expect(errors.map((e) => [e.row, e.code])).toEqual([
      [4, 'CAPACITY_FULL'], [5, 'NOT_ELIGIBLE'], [6, 'DUPLICATE_REGISTRATION'], [7, 'NOT_FOUND'], [7, 'NOT_FOUND']]);
    expect((await admin.get(`/registrations?offeringId=${offering.id}`)).body.data).toEqual([]);

    const good = ['roll_number,course_code', line(students[0]), line(students[1])].join('\n');
    expect((await done(load(good, '&dryRun=true'))).errors).toEqual([]);
    expect((await admin.get(`/registrations?offeringId=${offering.id}`)).body.data).toEqual([]);
    await load(good).expect(200);
    expect((await admin.get(`/registrations?offeringId=${offering.id}`)).body.data).toHaveLength(2);
  });

  test('ask for a section when a course has several offerings', async () => {
    const first = await c.offering({ section: 'A', rules: c.coreRule() });
    const second = await created(admin.post('/course-offerings', { courseId: first.courseId, semesterId: c.semester.id, capacity: 50, section: 'B' }));
    await admin.put(`/course-offerings/${second.id}/eligibility-rules`, { rules: c.coreRule() }).expect(200);
    await admin.post('/course-offerings', { courseId: first.courseId, semesterId: c.semester.id, capacity: 50, section: 'B' }).expect(409);
    const student = await c.student();
    const vague = await load(`roll_number,course_code\n${student.rollNumber},${first.courseCode}`).expect(409);
    expect(vague.body.error.details[0].code).toBe('AMBIGUOUS');
    await load(`roll_number,course_code,section\n${student.rollNumber},${first.courseCode},b`).expect(200);
    expect((await admin.get(`/registrations?studentId=${student.id}`)).body.data[0].offeringId).toBe(second.id);
  });
});

test('external courses stay apart from registrations', async () => {
  const course = await created(admin.post('/external-courses', { provider: 'NPTEL', code: 'noc26-cs01', title: 'Cloud Computing', durationWeeks: 12 }));
  const student = await c.student();
  const enrol = () => admin.post('/external-enrolments', { externalCourseId: course.id, rollNumber: student.rollNumber, semesterId: c.semester.id });
  const enrolment = await created(enrol());
  await enrol().expect(409);
  await admin.post(`/external-enrolments/${enrolment.id}/complete`, { completedOn: '2999-01-01' }).expect(400);
  expect(await done(admin.post(`/external-enrolments/${enrolment.id}/complete`, { completedOn: c.START, score: 81.5 }))).toMatchObject({ status: 'COMPLETED', score: 81.5 });
  await admin.post(`/external-enrolments/${enrolment.id}/drop`).expect(409);
  const session = await c.as(student);
  expect((await session.get('/students/me/external-courses')).body.data).toHaveLength(1);
  expect((await session.get('/students/me/courses')).body.data).toEqual([]);
});
