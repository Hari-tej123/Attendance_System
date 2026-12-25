const ExcelJS = require('exceljs');
const { pool, auditRows, useDatabase } = require('./helpers/app');
const { buildCampus, created, done } = require('./helpers/campus');
const { prepare, classroom, open, hold } = require('./helpers/classroom');
const { today, addDays } = require('../src/utils/dates');

useDatabase();
const code = (res) => res.body.error?.code;
let c;
let admin;
let cse;
let ece;
let hod;
const students = [];
beforeAll(async () => {
  c = await buildCampus();
  ({ admin } = c);
  await prepare(c);
  cse = await classroom(c, 'CSE', ['CSE', 'CSE']);
  ece = await classroom(c, 'ECE', ['ECE', 'CSE']);
  for (const [i, marks] of ['PP', 'PA', 'PA', 'DE'].entries()) await hold(c, cse, marks, { classDate: addDays(today(), -10 + i) });
  await hold(c, ece, 'PA', { classDate: addDays(today(), -3) });
  for (const s of cse.students) students.push(await c.as(s));
  const head = await c.faculty('CSE');
  await admin.post('/hod-assignments', { departmentId: c.departments.CSE.id, facultyId: head.id }).expect(201);
  hod = await c.as(head);
}, 60000);

const rows = async (who, path) => (await done(who.get(path))).rows;

describe('reports', () => {
  test('a student report by course and class by class', async () => {
    const [row] = await rows(students[1], '/students/me/report');
    expect(row).toMatchObject({ attended: 1, total: 3, percentage: 33.33, standing: 'BELOW' });
    expect(await rows(students[1], '/students/me/report?view=classes')).toHaveLength(4);
    const from = addDays(today(), -9);
    expect((await rows(students[1], `/students/me/report?from=${from}&to=${addDays(today(), -8)}`))[0]).toMatchObject({ attended: 0, total: 2 });
    expect(await rows(students[1], `/students/me/report?view=classes&to=${from}`)).toHaveLength(2);
    expect(await rows(hod, `/reports/student?studentId=${cse.students[1].id}`)).toHaveLength(1);
  });

  test('course, department, defaulter and trend reports agree', async () => {
    expect((await rows(cse.teacher, `/reports/course?offeringId=${cse.offering.id}`)).map((r) => r.percentage)).toEqual([100, 33.33]);
    const department = await rows(hod, '/reports/department');
    expect(department).toEqual([expect.objectContaining({ classes: 4, students: 2, below: 1, attended: 5, total: 7 })]);
    expect((await rows(hod, '/reports/defaulters')).map((r) => r.studentId).sort()).toEqual([cse.students[1].id, ece.students[1].id].sort());
    expect(await rows(admin, '/reports/department')).toHaveLength(2);
    for (const by of ['week', 'month']) {
      const trend = await rows(hod, `/reports/attendance-trends?by=${by}`);
      expect(trend.reduce((n, r) => n + r.total, 0)).toBe(7);
    }
  });

  test('filters: academic year, semester, course and dates', async () => {
    expect(await rows(admin, `/reports/department?academicYearId=${c.year.id}`)).toHaveLength(2);
    expect(await rows(admin, `/reports/department?academicYearId=${c.year.id}&semesterId=${c.semester.id}&offeringId=${ece.offering.id}`)).toHaveLength(1);
    const next = await created(admin.post('/academic-years', { name: '2028-2029', startDate: addDays(c.END, 400), endDate: addDays(c.END, 700) }));
    expect(await rows(admin, `/reports/defaulters?academicYearId=${next.id}`)).toEqual([]);
    expect(code(await admin.get(`/reports/department?academicYearId=${next.id}&semesterId=${c.semester.id}`))).toBe('VALIDATION_ERROR');
    expect((await rows(admin, `/reports/department?offeringId=${cse.offering.id}&to=${addDays(today(), -10)}`))[0]).toMatchObject({ classes: 1, attended: 2, total: 2 });
    expect(code(await admin.get('/reports/department?from=2026-05-02&to=2026-05-01'))).toBe('VALIDATION_ERROR');
  });

  test('access follows role and ownership', async () => {
    expect((await students[0].get('/reports/department')).status).toBe(403);
    expect((await students[0].get(`/reports/student?studentId=${cse.students[1].id}`)).status).toBe(403);
    expect((await students[0].get(`/students/me/report?studentId=${cse.students[1].id}`)).status).toBe(400);
    expect((await cse.teacher.get('/reports/department')).status).toBe(403);
    expect((await cse.teacher.get(`/reports/course?offeringId=${ece.offering.id}`)).status).toBe(404);
    expect((await rows(cse.teacher, '/reports/defaulters')).map((r) => r.offeringId)).toEqual([cse.offering.id]);
    expect((await cse.teacher.get(`/reports/student?studentId=${ece.students[0].id}`)).status).toBe(404);
    expect((await hod.get(`/reports/department?departmentId=${c.departments.ECE.id}`)).status).toBe(403);
    expect((await hod.get(`/reports/course?offeringId=${ece.offering.id}`)).status).toBe(404);
  });

  test('CSV and Excel files hold the same rows and cannot run formulas', async () => {
    await pool.query(`UPDATE users SET full_name = '=HYPERLINK("http://x","y")' WHERE id = $1`, [cse.students[0].userId]);
    const path = `/reports/course?offeringId=${cse.offering.id}`;
    const csv = await cse.teacher.get(`${path}&format=csv`).expect(200);
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename=course-report-.*\.csv$/);
    const lines = csv.text.replace(/^\ufeff/, '').trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^Roll number,Student,Department,Attended/);
    expect(lines[1]).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    const res = await cse.teacher.get(`${path}&format=xlsx`).buffer().parse((r, cb) => {
      const parts = [];
      r.on('data', (x) => parts.push(x)).on('end', () => cb(null, Buffer.concat(parts)));
    }).expect(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.body);
    const sheet = book.worksheets[0];
    expect(sheet.rowCount).toBe(3);
    expect(sheet.getCell('B2').value).toBe(`'=HYPERLINK("http://x","y")`);
    expect(sheet.getCell('F3').value).toBe(33.33);
    expect((await auditRows('REPORT_EXPORTED')).map((r) => r.new_value.format)).toEqual(['csv', 'xlsx']);
  });
});

test('prediction uses the course requirement or a target from 1 to 100', async () => {
  const path = `/students/me/attendance/${cse.offering.id}/prediction`;
  expect(await done(students[1].get(path))).toMatchObject({ attended: 1, total: 3, target: 75, classesNeeded: 5, classesCanMiss: 0 });
  expect(await done(students[1].get(`${path}?target=100`))).toMatchObject({ classesNeeded: null });
  expect(await done(students[0].get(`${path}?target=50`))).toMatchObject({ classesNeeded: 0, classesCanMiss: 4 });
  for (const target of [0, 101, 74.5, 'x']) expect((await students[1].get(`${path}?target=${target}`)).status).toBe(400);
  expect((await students[1].get(`/students/me/attendance/${ece.offering.id}/prediction`)).status).toBe(404);
});

describe('QR attendance', () => {
  const claim = (who, token) => who.post('/attendance/qr-claims', { token });
  const tokenOf = ({ url }) => url.split('/#/scan/')[1];
  let session;
  let path;
  beforeAll(async () => {
    session = await open(c, cse, { classDate: today() });
    path = `/attendance/sessions/${session.id}/qr`;
  });

  test('a scan is a claim, not attendance; faculty still submit', async () => {
    const qr = await created(cse.teacher.post(path));
    expect(qr).toMatchObject({ ttlSeconds: 60, image: expect.stringMatching(/^data:image\/svg\+xml;base64,/) });
    const token = tokenOf(qr);
    expect((await pool.query('SELECT 1 FROM qr_tokens WHERE token_hash = $1', [token])).rowCount).toBe(0);
    expect(await created(claim(students[0], token))).toMatchObject({ courseCode: session.courseCode });
    const again = await Promise.all([claim(students[0], token), claim(students[0], token)]);
    expect(again.map(code)).toEqual(['ALREADY_CLAIMED', 'ALREADY_CLAIMED']);
    expect((await done(cse.teacher.get(`${path}/claims`))).map((x) => x.studentId)).toEqual([cse.students[0].id]);
    expect((await pool.query('SELECT 1 FROM attendance_records WHERE session_id = $1', [session.id])).rowCount).toBe(0);
  });

  test('expired, stopped and invented codes are refused', async () => {
    const old = tokenOf(await created(cse.teacher.post(path)));
    await pool.query("UPDATE qr_tokens SET expires_at = now() - interval '1 second' WHERE session_id = $1", [session.id]);
    expect(code(await claim(students[1], old))).toBe('QR_EXPIRED');
    const stopped = tokenOf(await created(cse.teacher.post(path)));
    await done(cse.teacher.del(path));
    expect(code(await claim(students[1], stopped))).toBe('QR_EXPIRED');
    expect(code(await claim(students[1], 'A'.repeat(43)))).toBe('QR_EXPIRED');
    expect((await claim(students[1], 'short')).status).toBe(400);
  });

  test('two scans at the same moment make one claim', async () => {
    const token = tokenOf(await created(cse.teacher.post(path)));
    const answers = await Promise.all([claim(students[1], token), claim(students[1], token)]);
    expect(answers.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  test('only registered students claim, only assigned faculty make codes, only for an open class today', async () => {
    const token = tokenOf(await created(cse.teacher.post(path)));
    const outsider = await c.as(ece.students[0]);
    expect(code(await claim(outsider, token))).toBe('NOT_ON_ROSTER');
    expect((await claim(cse.teacher, token)).status).toBe(403);
    expect((await students[0].post(path)).status).toBe(403);
    expect((await students[0].get(`${path}/claims`)).status).toBe(403);
    expect((await ece.teacher.post(path)).status).toBe(404);
    expect(code(await hod.post(path))).toBe('NOT_ASSIGNED');
    const earlier = await open(c, cse, { classDate: addDays(today(), -1) });
    expect(code(await cse.teacher.post(`/attendance/sessions/${earlier.id}/qr`))).toBe('NOT_TODAY');
    await created(cse.teacher.post(`/attendance/sessions/${session.id}/records`, { records: cse.students.map((s) => ({ studentId: s.id, status: 'PRESENT' })) }));
    expect(code(await claim(students[0], token))).toBe('ALREADY_SUBMITTED');
    expect(code(await cse.teacher.post(path))).toBe('ALREADY_SUBMITTED');
  });
});
