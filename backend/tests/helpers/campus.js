const { pool, createApp, createUser, loggedIn } = require('./app');
const { nameOf } = require('./names');
const { today, addDays } = require('../../src/utils/dates');

const START = addDays(today(), -28);
const END = addDays(today(), 70);
const at = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const must = (status) => async (promise) => {
  const res = await promise;
  if (res.status !== status) throw new Error(`Expected ${status}, got ${res.status}: ${JSON.stringify(res.body.error)}`);
  return res.body.data;
};
const created = must(201);
const done = must(200);

/**
 * A small institute built through the API: departments CSE and ECE, one programme and batch
 * each, and a running semester whose registration is open.
 */
async function buildCampus() {
  const app = createApp();
  await createUser('admin@campusattend.example', ['ADMIN']);
  const admin = await loggedIn('admin@campusattend.example', app);
  const c = { app, admin, START, END, departments: {}, batches: {}, programmes: {} };
  for (const code of ['CSE', 'ECE']) {
    c.departments[code] = await created(admin.post('/departments', { code, name: `${code} department` }));
    c.programmes[code] = await created(admin.post('/programmes', { departmentId: c.departments[code].id, code: 'BT', name: `B.Tech ${code}`, durationSemesters: 8 }));
    c.batches[code] = await created(admin.post('/batches', { programmeId: c.programmes[code].id, admissionYear: 2025, name: `${code} 2025` }));
  }
  const year = await created(admin.post('/academic-years', { name: '2026-2027', startDate: addDays(START, -30), endDate: addDays(END, 200) }));
  c.semester = await created(admin.post('/semesters', {
    academicYearId: year.id, term: 'ODD', startDate: START, endDate: END, registrationOpensAt: at(-20), registrationClosesAt: at(5), status: 'ACTIVE',
  }));
  c.year = year;

  let n = 0;
  /** Adds a student with a login that works at once. Returns the profile. */
  c.student = async (department = 'CSE', extra = {}) => {
    n += 1;
    const { student } = await created(admin.post('/students', {
      rollNumber: `${department}${100 + n}`, fullName: nameOf(n), email: `s${n}@campusattend.example`,
      batchId: c.batches[department].id, currentSemesterNo: 3, section: 'A', ...extra,
    }));
    return student;
  };
  c.faculty = async (department = 'CSE') => {
    n += 1;
    return (await created(admin.post('/faculty', {
      facultyCode: `F${100 + n}`, fullName: nameOf(n), email: `f${n}@campusattend.example`, departmentId: c.departments[department].id, designation: 'Professor',
    }))).faculty;
  };
  /** Logs in as a person created above. */
  c.as = async ({ userId, email }) => {
    await pool.query(
      `UPDATE users SET must_change_password = false, password_hash = (SELECT password_hash FROM users WHERE email = 'admin@campusattend.example') WHERE id = $1`, [userId]);
    return loggedIn(email, app);
  };
  c.offering = async ({ category = 'CORE', department = 'CSE', rules, ...extra } = {}) => {
    n += 1;
    const course = await created(admin.post('/courses', {
      departmentId: c.departments[department].id, code: `${department}${300 + n}`, name: `Course ${n}`, credits: 3, category,
    }));
    const offering = await created(admin.post('/course-offerings', { courseId: course.id, semesterId: c.semester.id, capacity: 50, ...extra }));
    if (rules) await done(admin.put(`/course-offerings/${offering.id}/eligibility-rules`, { rules }));
    return offering;
  };
  c.coreRule = (department = 'CSE') => [{ category: 'CORE', departmentId: c.departments[department].id }];
  c.register = (offering, student, extra = {}) => admin.post('/registrations', { offeringId: offering.id, studentId: student.id, ...extra });
  c.finalize = (offering) => done(admin.post('/registrations/finalize', { offeringIds: [offering.id] }));
  return c;
}

module.exports = { buildCampus, created, done, at };
