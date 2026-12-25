const { pool } = require('../config/db');
const { semesters, academicYears } = require('../repositories/academicRepositories');
const statistics = require('../repositories/statisticsRepository');
const { scopeOf } = require('./accessService');
const audit = require('./auditService');
const { percentageOf } = require('./calculationService');
const { departmentScope, semesterOf, studentFor } = require('./statisticsService');
const { badRequest, conflict, notFound } = require('../utils/errors');
const { today } = require('../utils/dates');
const { writeCsv, writeExcel } = require('../utils/spreadsheet');

// Every report is one table: { title, columns: [{ key, label, type }], items, total }. Screens and
// files are both made from it, so they always agree. Access is that of the statistics pages.

const MAX_EXPORT_ROWS = 50_000;
const column = (key, label, type = 'text') => ({ key, label, type });
const COURSE = [column('courseCode', 'Course'), column('courseName', 'Course name'), column('section', 'Section')];
const PERSON = [column('rollNumber', 'Roll number'), column('fullName', 'Student'), column('departmentCode', 'Department')];
const COUNTS = [column('attended', 'Attended', 'number'), column('total', 'Classes', 'number'), column('percentage', 'Attendance %', 'percent')];
const REQUIRED = column('requiredPercent', 'Required %', 'number');
const STANDING = column('standing', 'Standing', 'standing');
const TERM = column('semester', 'Semester');

const termName = ({ term, academicYear }) => `${term === 'ODD' ? 'Odd' : 'Even'} ${academicYear}`;
const withPercent = (rows) => rows.map((r) => ({ ...r, percentage: percentageOf(r.attended, r.total), ...(r.term && { semester: termName(r) }) }));

/** The semesters asked for: one, all of an academic year, the one of a course, or the current one. */
async function periodOf(ctx, { academicYearId, semesterId, offeringId }) {
  if (academicYearId) {
    const year = await academicYears.findById(pool, ctx.user.instituteId, academicYearId);
    if (!year) throw notFound('Academic year');
    const { items } = await semesters.list(pool, ctx.user.instituteId, { academicYearId, page: 1, pageSize: 10 });
    const chosen = semesterId ? items.filter((s) => s.id === semesterId) : items;
    if (semesterId && !chosen.length) throw badRequest('VALIDATION_ERROR', 'This semester is not in the academic year.', [{ field: 'semesterId', message: 'Not in this year' }]);
    return { ids: chosen.map((s) => s.id), text: semesterId ? termName(chosen[0]) : year.name };
  }
  const id = semesterId ?? (offeringId && await statistics.semesterOfOffering(pool, ctx.user.instituteId, offeringId, { all: true }));
  const semester = await semesterOf(ctx, id || undefined);
  return semester ? { ids: [semester.id], text: termName(semester) } : { ids: [], text: 'No semester' };
}

/** Everything the user may see, or one department they oversee. A course outside it does not exist for them. */
async function reportScope(ctx, { departmentId, offeringId }) {
  const scope = departmentId ? await departmentScope(ctx, departmentId) : await scopeOf(ctx);
  if (offeringId && !(await statistics.semesterOfOffering(pool, ctx.user.instituteId, offeringId, scope))) throw notFound('Course offering');
  return scope;
}

async function student(ctx, { studentId, view, ...filters }, paging) {
  const { student: person, scope } = await studentFor(ctx, studentId ?? 'me');
  const period = await periodOf(ctx, filters);
  const { offeringId, from, to } = filters;
  const base = { period, title: `Attendance of ${person.fullName} (${person.rollNumber})` };
  if (view === 'classes') {
    const { items, total } = await statistics.listHistory(pool, person.id, scope, { offeringId, semesterId: period.ids, from, to, ...paging });
    return {
      ...base, title: `${base.title}, class by class`, items, total,
      columns: [column('classDate', 'Date', 'date'), column('startTime', 'Starts'), ...COURSE, column('classType', 'Type'), column('topic', 'Topic'), column('status', 'Attendance', 'mark')],
    };
  }
  const { items, total } = await statistics.listEnrolments(pool, period.ids, scope, { studentId: person.id, offeringId, from, to, ...paging });
  return { ...base, items: withPercent(items), total, columns: [...COURSE, TERM, ...COUNTS, REQUIRED, STANDING] };
}

async function course(ctx, { offeringId, from, to }, paging) {
  const scope = await reportScope(ctx, { offeringId });
  const period = await periodOf(ctx, { offeringId });
  const [found] = await statistics.allCourses(pool, period.ids, { all: true }, { offeringId, from, to });
  if (!found) throw notFound('Course offering'); // cancelled
  const { items, total } = await statistics.listEnrolments(pool, period.ids, scope, { offeringId, from, to, ...paging });
  return {
    period, title: `Attendance in ${found.courseCode} ${found.courseName}${found.section ? ` (${found.section})` : ''}, ${found.classes} classes held`,
    items: withPercent(items), total, columns: [...PERSON, ...COUNTS, REQUIRED, STANDING],
  };
}

async function department(ctx, { departmentId, ...filters }, paging) {
  const scope = await departmentScope(ctx, departmentId);
  const period = await periodOf(ctx, filters);
  const { offeringId, from, to } = filters;
  const { items, total } = await statistics.listCourses(pool, period.ids, scope, { offeringId, from, to, ...paging });
  return {
    period, title: 'Attendance by course', items: withPercent(items), total,
    columns: [column('departmentCode', 'Department'), ...COURSE, TERM, column('facultyNames', 'Faculty', 'list'), column('students', 'Students', 'number'),
      column('classes', 'Classes held', 'number'), column('cancelled', 'Cancelled', 'number'), column('percentage', 'Attendance %', 'percent'),
      REQUIRED, column('below', 'Students below required', 'number')],
  };
}

async function defaulters(ctx, filters, paging) {
  const scope = await reportScope(ctx, filters);
  const period = await periodOf(ctx, filters);
  const { offeringId, from, to } = filters;
  const { items, total } = await statistics.listEnrolments(pool, period.ids, scope, { standing: 'BELOW', offeringId, from, to, ...paging });
  return { period, title: 'Students below the required attendance', items: withPercent(items), total, columns: [...PERSON, ...COURSE, TERM, ...COUNTS, REQUIRED] };
}

async function trends(ctx, { by, ...filters }, { page, pageSize }) {
  const scope = await reportScope(ctx, filters);
  const period = await periodOf(ctx, filters);
  const { offeringId, from, to } = filters;
  const rows = (await statistics.trend(pool, period.ids, scope, { offeringId, from, to })).filter((r) => r[by])
    .map((r) => ({ startDate: r[by], classes: r.classes, attended: r.attended, total: r.total }));
  return {
    period, title: by === 'week' ? 'Attendance by week' : 'Attendance by month', items: withPercent(rows).slice((page - 1) * pageSize, page * pageSize), total: rows.length,
    columns: [column('startDate', by === 'week' ? 'Week starting' : 'Month starting', 'date'), column('classes', 'Classes held', 'number'),
      column('attended', 'Attended', 'number'), column('total', 'Possible', 'number'), column('percentage', 'Attendance %', 'percent')],
  };
}

const REPORTS = { student, course, department, defaulters, trends };

// ---- Files

const TEXT = {
  standing: { GOOD: 'On track', WARNING: 'Close to the limit', BELOW: 'Below required', NO_CLASSES: 'No classes yet' },
  mark: { PRESENT: 'Present', ABSENT: 'Absent', ON_DUTY: 'On duty', EXCUSED: 'Excused' },
};
function cellOf(row, { key, type }) {
  const value = row[key];
  if (type === 'mark') return row.isCancelled ? 'Cancelled' : TEXT.mark[value] ?? 'Not recorded';
  if (type === 'standing') return TEXT.standing[value];
  if (type === 'percent') return value ?? 'No classes yet';
  if (type === 'list') return value.join(', ');
  return value ?? '';
}

async function view(ctx, name, filters, paging) {
  const { period, ...report } = await REPORTS[name](ctx, filters, paging);
  return { ...report, period: period.text };
}

/** Personal data leaves the system here, so each file is noted in the audit log. */
async function exportFile(ctx, name, format, filters) {
  const { period, title, columns, items, total } = await REPORTS[name](ctx, filters, { page: 1, pageSize: MAX_EXPORT_ROWS });
  if (total > MAX_EXPORT_ROWS) throw conflict('REPORT_TOO_LARGE', `This report has ${total} rows; a file can hold ${MAX_EXPORT_ROWS}. Narrow the filters.`);
  const header = columns.map((c) => c.label);
  const rows = items.map((row) => columns.map((c) => cellOf(row, c)));
  const about = [['Report', title], ['Period', period.text], ['From', filters.from ?? 'Start'], ['To', filters.to ?? 'Today'], ['Created on', today()], ['Rows', total]];
  const content = format === 'csv' ? writeCsv(header, rows) : await writeExcel(header, rows, about);
  await audit.record(pool, ctx, { action: 'REPORT_EXPORTED', entityType: 'report', newValue: { report: name, format, rows: total, ...filters } });
  return { fileName: `${name}-report-${today()}.${format}`, content };
}

module.exports = { view, exportFile };
