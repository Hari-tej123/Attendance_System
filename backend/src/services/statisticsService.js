const { pool } = require('../config/db');
const { calendar, semesters } = require('../repositories/academicRepositories');
const statistics = require('../repositories/statisticsRepository');
const students = require('../repositories/studentRepository');
const timetable = require('../repositories/timetableRepository');
const { scopeOf, ensureDepartment } = require('./accessService');
const attendanceService = require('./attendanceService');
const { percentageOf, predict } = require('./calculationService');
const { classDaysUntil, dayRules } = require('./classDays');
const facultyService = require('./facultyService');
const studentService = require('./studentService');
const { forbidden, notFound } = require('../utils/errors');
const { today, addDays } = require('../utils/dates');

const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);
const NOTHING = { items: [], total: 0 };

// ---- Semester, scope and shared shapes

/** The chosen semester, or the current one. Null when the institute has none yet. */
async function semesterOf(ctx, semesterId) {
  const id = semesterId ?? await semesters.findCurrent(pool, ctx.user.instituteId, today());
  const semester = id && await semesters.findById(pool, ctx.user.instituteId, id);
  if (semesterId && !semester) throw notFound('Semester');
  return semester || null;
}
const describe = ({ id, term, academicYear, startDate, endDate, status }) => ({ id, term, academicYear, startDate, endDate, status });
const daysSoFar = async (semester) => classDaysUntil(semester, today(), await calendar.listAll(pool, semester.id));

/**
 * What the department pages cover: a chosen department, or everything the user oversees. Courses an
 * HOD teaches in other departments are left out.
 */
async function departmentScope(ctx, departmentId) {
  const scope = await scopeOf(ctx);
  if (departmentId) {
    ensureDepartment(scope, departmentId);
    return { today: scope.today, all: false, departmentIds: [departmentId], facultyId: null };
  }
  if (!scope.all && !scope.departmentIds.length) throw forbidden('NOT_HOD', 'You are not the HOD of a department at present.');
  return { ...scope, facultyId: null };
}

const courseOf = (row, unsubmitted) => ({
  ...row, percentage: percentageOf(row.attended, row.total), unsubmitted: unsubmitted.get(row.offeringId) ?? 0,
});
const enrolmentOf = (row) => ({ ...row, percentage: percentageOf(row.attended, row.total) });

const totalsOf = (courses) => ({
  courses: courses.length, classes: sum(courses, 'classes'), cancelled: sum(courses, 'cancelled'), unsubmitted: sum(courses, 'unsubmitted'),
  attended: sum(courses, 'attended'), total: sum(courses, 'total'), percentage: percentageOf(sum(courses, 'attended'), sum(courses, 'total')),
});

/** { weekly, monthly }: periods in which at least one class was held, oldest first. */
function trendOf(rows) {
  const series = (key) => rows.filter((r) => r[key]).map((r) => ({
    startDate: r[key], classes: r.classes, attended: r.attended, total: r.total, percentage: percentageOf(r.attended, r.total),
  }));
  return { weekly: series('week'), monthly: series('month') };
}

async function coursesIn(semester, scope, days, filter) {
  const [rows, unsubmitted] = await Promise.all([
    statistics.allCourses(pool, semester.id, scope, filter), statistics.countUnsubmitted(pool, semester.id, scope, days, filter)]);
  return rows.map((row) => courseOf(row, unsubmitted));
}

// ---- HOD, and administrators looking at a department

async function departmentOverview(ctx, { semesterId, departmentId }) {
  const [semester, scope] = await Promise.all([semesterOf(ctx, semesterId), departmentScope(ctx, departmentId)]);
  if (!semester) return { semester: null };
  const days = await daysSoFar(semester);
  const [courses, below, trend] = await Promise.all([
    coursesIn(semester, scope, days), statistics.countBelow(pool, semester.id, scope), statistics.trend(pool, semester.id, scope)]);
  return { semester: describe(semester), totals: totalsOf(courses), below, ...trendOf(trend) };
}

async function departmentCourses(ctx, { semesterId, departmentId, ...filter }) {
  const [semester, scope] = await Promise.all([semesterOf(ctx, semesterId), departmentScope(ctx, departmentId)]);
  if (!semester) return NOTHING;
  const [{ items, total }, unsubmitted] = await Promise.all([
    statistics.listCourses(pool, semester.id, scope, filter), daysSoFar(semester).then((days) => statistics.countUnsubmitted(pool, semester.id, scope, days))]);
  return { items: items.map((row) => courseOf(row, unsubmitted)), total };
}

/** Students of the department's courses, and the department's own students in any course. */
async function departmentStudents(ctx, { semesterId, departmentId, ...filter }) {
  const [semester, scope] = await Promise.all([semesterOf(ctx, semesterId), departmentScope(ctx, departmentId)]);
  if (!semester) return NOTHING;
  const { items, total } = await statistics.listEnrolments(pool, semester.id, scope, filter);
  return { items: items.map(enrolmentOf), total };
}
const departmentDefaulters = (ctx, filters) => departmentStudents(ctx, { ...filters, standing: 'BELOW' });

async function departmentFaculty(ctx, { semesterId, departmentId, ...filter }) {
  const [semester, scope] = await Promise.all([semesterOf(ctx, semesterId), departmentScope(ctx, departmentId)]);
  return semester ? statistics.listFaculty(pool, semester.id, scope, await daysSoFar(semester), filter) : NOTHING;
}

// ---- Administrator

async function instituteOverview(ctx, { semesterId }) {
  const semester = await semesterOf(ctx, semesterId);
  const people = await statistics.countPeople(pool, ctx.user.instituteId);
  if (!semester) return { semester: null, people };
  const scope = { all: true };
  const days = await daysSoFar(semester);
  const [courses, below, trend, gaps] = await Promise.all([
    coursesIn(semester, scope, days), statistics.countBelow(pool, semester.id, scope), statistics.trend(pool, semester.id, scope),
    statistics.setupGaps(pool, ctx.user.instituteId, semester.id, semester.startDate <= today())]);
  const departments = [...Map.groupBy(courses, (c) => c.departmentId)].map(([departmentId, rows]) => ({
    departmentId, code: rows[0].departmentCode, name: rows[0].departmentName, ...totalsOf(rows), below: sum(rows, 'below'),
  })).sort((a, b) => a.code.localeCompare(b.code));
  return { semester: describe(semester), people, totals: totalsOf(courses), below, departments, gaps, ...trendOf(trend) };
}

// ---- Faculty, and anyone looking at one course

async function facultyOverview(ctx, { semesterId }) {
  const [semester, person] = await Promise.all([semesterOf(ctx, semesterId), facultyService.ownProfile(ctx)]);
  if (!semester) return { semester: null, courses: [] };
  const scope = { today: today(), all: false, departmentIds: [], facultyId: person.id };
  const courses = await coursesIn(semester, scope, await daysSoFar(semester));
  return { semester: describe(semester), totals: { ...totalsOf(courses), below: sum(courses, 'below') }, courses };
}

/** The offering's semester, if the user may see the offering. */
async function visibleOffering(ctx, offeringId) {
  const scope = await scopeOf(ctx);
  const semesterId = await statistics.semesterOfOffering(pool, ctx.user.instituteId, offeringId, scope);
  if (!semesterId) throw notFound('Course offering');
  return { scope, semester: await semesterOf(ctx, semesterId) };
}

async function courseStatistics(ctx, offeringId) {
  const { scope, semester } = await visibleOffering(ctx, offeringId);
  const [[course], trend] = await Promise.all([
    // Whoever may see the course sees all its unsubmitted classes, also a colleague's.
    coursesIn(semester, { all: true }, await daysSoFar(semester), { offeringId }), statistics.trend(pool, semester.id, scope, { offeringId })]);
  if (!course) throw notFound('Course offering'); // cancelled
  return { semester: describe(semester), course, ...trendOf(trend) };
}

async function courseStudents(ctx, offeringId, filter) {
  const { scope, semester } = await visibleOffering(ctx, offeringId);
  const { items, total } = await statistics.listEnrolments(pool, semester.id, scope, { ...filter, offeringId });
  return { items: items.map(enrolmentOf), total };
}

/** Classes that ended without attendance. mine: only those the user should mark as faculty. */
async function listUnsubmitted(ctx, { semesterId, departmentId, mine, ...filter }) {
  const semester = await semesterOf(ctx, semesterId);
  if (!semester) return NOTHING;
  let scope;
  if (departmentId) scope = await departmentScope(ctx, departmentId);
  else scope = await scopeOf(ctx);
  if (mine) scope = { today: today(), all: false, departmentIds: [], facultyId: (await facultyService.ownProfile(ctx)).id };
  return statistics.listUnsubmitted(pool, semester.id, scope, await daysSoFar(semester), filter);
}

// ---- One student: their own pages, and the same view for staff

const own = async (ctx) => ({ student: await studentService.ownProfile(ctx), scope: { all: true } });

/**
 * Administrators see every course, HODs every course of their own students, and everyone else (also
 * an HOD, for other departments' students) only courses they oversee or teach.
 */
async function asStaff(ctx, studentId) {
  const student = await students.findById(pool, ctx.user.instituteId, studentId);
  const scope = await scopeOf(ctx);
  if (student && (scope.all || scope.departmentIds.includes(student.departmentId))) return { student, scope: { all: true } };
  if (!student || !(await attendanceService.listCourses(student, scope)).length) throw notFound('Student');
  return { student, scope };
}
const studentFor = (ctx, studentId) => (studentId === 'me' ? own(ctx) : asStaff(ctx, studentId));

async function studentCourses(ctx, studentId) {
  const { student, scope } = await studentFor(ctx, studentId);
  const { id, rollNumber, fullName, departmentCode, batchName, currentSemesterNo, section } = student;
  return { student: { id, rollNumber, fullName, departmentCode, batchName, currentSemesterNo, section }, courses: await attendanceService.listCourses(student, scope) };
}

async function studentCourse(ctx, studentId, offeringId) {
  const { student, scope } = await studentFor(ctx, studentId);
  const course = (await attendanceService.listCourses(student, scope)).find((c) => c.offeringId === offeringId);
  if (!course) throw notFound('Course');
  return { course, ...trendOf(await statistics.trend(pool, course.semesterId, scope, { offeringId, studentId: student.id })) };
}

/** What a student needs for a target, by default the requirement of the course. */
async function studentPrediction(ctx, offeringId, { target }) {
  const { course } = await studentCourse(ctx, 'me', offeringId);
  const { attended, total, percentage, requiredPercent } = course;
  return { offeringId, attended, total, percentage, target: target ?? requiredPercent, ...predict(attended, total, target ?? requiredPercent) };
}

const EXEMPT = ['ON_DUTY', 'EXCUSED'];
async function studentHistory(ctx, studentId, { exempt, status, ...filter }) {
  const { student, scope } = await studentFor(ctx, studentId);
  return statistics.listHistory(pool, student.id, scope, { ...filter, statuses: exempt ? EXEMPT : status && [status] });
}

/** A month of classes for the calendar, with the semester's holidays. month: YYYY-MM */
async function studentMonth(ctx, studentId, { month }) {
  const { student, scope } = await studentFor(ctx, studentId);
  const from = `${month}-01`;
  const to = addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1);
  const { items } = await statistics.listHistory(pool, student.id, scope, { from, to, page: 1, pageSize: 1000 });
  const running = await semesters.listBetween(pool, ctx.user.instituteId, from, to);
  const events = (await Promise.all(running.map((s) => calendar.listAll(pool, s.id)))).flat()
    .filter((e) => e.startDate <= to && e.endDate >= from).map(({ eventType, title, startDate, endDate }) => ({ eventType, title, startDate, endDate }));
  return { month, classes: items, events };
}

async function studentOverview(ctx, { semesterId }) {
  const student = await studentService.ownProfile(ctx);
  const semester = await semesterOf(ctx, semesterId);
  if (!semester) return { semester: null, courses: [], today: { notice: null, classes: [] }, recent: [] };
  const date = today();
  const [courses, slots, events, { items: recent }] = await Promise.all([
    attendanceService.listCourses(student, { all: true }), timetable.listForStudent(pool, student.id, semester.id, date),
    calendar.listAll(pool, semester.id), statistics.listHistory(pool, student.id, { all: true }, { semesterId: semester.id, page: 1, pageSize: 5 })]);
  const running = semester.startDate <= date && date <= semester.endDate;
  const day = running ? dayRules(semester, date, events) : { isClassDay: false, notice: 'No classes: the semester is not running today' };
  return {
    semester: describe(semester),
    courses: courses.filter((c) => c.semesterId === semester.id && c.isRegistered),
    today: { notice: day.notice, classes: day.isClassDay ? slots.filter((s) => s.weekday === day.weekday && s.effectiveFrom <= date) : [] },
    recent,
  };
}

module.exports = {
  departmentOverview, departmentCourses, departmentStudents, departmentDefaulters, departmentFaculty, instituteOverview, facultyOverview,
  courseStatistics, courseStudents, listUnsubmitted, studentCourses, studentCourse, studentPrediction, studentHistory, studentMonth, studentOverview,
  semesterOf, departmentScope, studentFor,
};
