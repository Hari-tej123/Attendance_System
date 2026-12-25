import { api, query } from '../api.js';
import { trendCard } from '../charts.js';
import { filterBar, listCard } from '../crud.js';
import { asyncRegion, badge, button, formatDate, formatDateTime, h, pageHead, table, toast } from '../dom.js';
import { departmentOptions, semesterOptions, termName } from '../options.js';
import { courseCode, percentText, plural, standingBadge, STANDING_OPTIONS, tiles } from '../statistics.js';
import { startClass } from './attendance.js';

// Kept while moving between the tabs and pages of the overview.
const chosen = { semesterId: '', departmentId: '' };
const bySemester = { name: 'semesterId', label: 'Semester', options: semesterOptions, all: 'Current semester' };
const byDepartment = { name: 'departmentId', label: 'Department', options: departmentOptions };
const NO_SEMESTER = 'No semester has been set up yet.';

const totalTiles = (t, below, { unsubmittedHref, belowHref } = {}) => [
  { label: 'Attendance', value: percentText(t.percentage), note: plural(t.classes, 'class held', 'classes held') },
  { label: 'Students below required', value: below.students, bad: below.students > 0, note: `In ${plural(below.enrolments, 'course registration')}`, href: belowHref },
  { label: 'Classes without attendance', value: t.unsubmitted, bad: t.unsubmitted > 0, note: `${t.cancelled} cancelled`, href: unsubmittedHref },
];

// ---- Institute, for administrators

const GAPS = {
  DEPARTMENT_WITHOUT_HOD: ['department has no HOD', 'departments have no HOD', () => '#/faculty'],
  OFFERING_WITHOUT_FACULTY: ['course has no faculty', 'courses have no faculty', (e) => `#/offerings/${e.id}`],
  OFFERING_WITHOUT_STUDENTS: ['course has no students', 'courses have no students', (e) => `#/offerings/${e.id}`],
  OFFERING_WITH_REQUESTS: ['course has requests waiting for approval', 'courses have requests waiting for approval', (e) => `#/offerings/${e.id}`],
  OFFERING_NOT_FINALIZED: ['course is not finalised, so attendance cannot start', 'courses are not finalised, so attendance cannot start', (e) => `#/offerings/${e.id}`],
  OFFERING_NOT_SCHEDULED: ['course is not in a published timetable', 'courses are not in a published timetable', () => '#/timetables'],
};

export function instituteView() {
  chosen.departmentId = '';
  const { region, reload } = asyncRegion(() => api.get(`/admin/dashboard${query({ semesterId: chosen.semesterId })}`), ({ data }) => {
    const people = [{ label: 'Active students', value: data.people.students, href: '#/students' }, { label: 'Active faculty', value: data.people.faculty, href: '#/faculty' }];
    if (!data.semester) return [tiles(people), h('p', { class: 'state' }, NO_SEMESTER, ' ', h('a', { href: '#/setup/semesters' }, 'Add one'))];
    return [
      h('p', { class: 'muted' }, termName(data.semester)),
      tiles([...totalTiles(data.totals, data.below, { unsubmittedHref: '#/unsubmitted', belowHref: '#/department/below' }), ...people, { label: 'Courses', value: data.totals.courses, href: '#/department/courses' }]),
      data.gaps.length > 0 && h('div', { class: 'alert soft' }, h('strong', {}, 'Still to set up'), h('ul', {}, data.gaps.map((g) => {
        const [one, many, link] = GAPS[g.code];
        return h('li', {}, `${plural(g.count, one, many)}: `, g.examples.map((e, i) => [i > 0 && ', ', h('a', { href: link(e) }, e.label)]), g.count > g.examples.length && ` and ${g.count - g.examples.length} more`);
      }))),
      trendCard(data),
      h('section', { class: 'card' }, h('h2', {}, 'Departments'), table('Departments', [
        { label: 'Department', cell: (d) => [h('a', { href: '#/department', onClick: () => { chosen.departmentId = String(d.departmentId); } }, d.code), h('div', { class: 'muted small' }, d.name)] },
        { label: 'Attendance', cell: (d) => percentText(d.percentage) }, { label: 'Courses', cell: (d) => d.courses }, { label: 'Classes held', cell: (d) => d.classes },
        { label: 'Below required', cell: (d) => d.below }, { label: 'Without attendance', cell: (d) => d.unsubmitted },
      ], data.departments, 'No department offers a course this semester.')),
    ].filter(Boolean);
  });
  reload();
  return [pageHead('Institute overview'), filterBar(chosen, [bySemester], reload), region];
}

// ---- Department, for HODs and administrators

const courseColumns = [
  { label: 'Course', cell: (c) => [h('a', { href: `#/statistics/${c.offeringId}` }, courseCode(c)), h('div', { class: 'muted small' }, c.courseName)] },
  { label: 'Faculty', cell: (c) => c.facultyNames.join(', ') || 'None yet' },
  { label: 'Attendance', cell: (c) => percentText(c.percentage) },
  { label: 'Classes', cell: (c) => [`${c.classes} held`, c.unsubmitted > 0 && h('div', {}, badge(`${c.unsubmitted} without attendance`, 'bad'))] },
  { label: 'Below required', cell: (c) => `${c.below} of ${c.students}` },
];
const studentColumns = (withCourse) => [
  { label: 'Student', cell: (r) => [h('a', { href: withCourse ? `#/student/${r.studentId}` : `#/student/${r.studentId}/${r.offeringId}` }, r.fullName), h('div', { class: 'muted small' }, `${r.rollNumber}, ${r.departmentCode}`)] },
  withCourse && { label: 'Course', cell: (r) => [courseCode(r), h('div', { class: 'muted small' }, r.courseName)] },
  { label: 'Attendance', cell: (r) => (r.percentage === null ? '' : [`${r.percentage}%`, h('div', { class: 'muted small' }, `${r.attended} of ${r.total}, ${r.requiredPercent}% required`)]) },
  { label: 'Standing', cell: (r) => standingBadge(r.standing) },
].filter(Boolean);
const search = (text) => ({ name: 'q', label: 'Search', search: text });

const DEPARTMENT = {
  '': ['Overview', () => {
    const { region, reload } = asyncRegion(() => api.get(`/hod/dashboard${query(chosen)}`), ({ data }) => (!data.semester ? h('p', { class: 'state' }, NO_SEMESTER) : [
      h('p', { class: 'muted' }, termName(data.semester)),
      tiles([...totalTiles(data.totals, data.below, { unsubmittedHref: '#/unsubmitted', belowHref: '#/department/below' }), { label: 'Courses', value: data.totals.courses, href: '#/department/courses' }]),
      trendCard(data)]));
    reload();
    return region;
  }],
  courses: ['Courses', () => listCard({ caption: 'Courses', path: '/hod/courses', filters: chosen, columns: courseColumns, filterDefs: [search('Course code or name')], empty: 'No courses match.' }).card],
  students: ['Students', () => listCard({
    caption: 'Students', path: '/hod/attendance', filters: chosen, columns: studentColumns(true), empty: 'No students match.',
    filterDefs: [search('Name, roll number or course'), { name: 'standing', label: 'Standing', options: STANDING_OPTIONS }] }).card],
  below: ['Below required', () => listCard({
    caption: 'Students below required', path: '/hod/defaulters', filters: chosen, columns: studentColumns(true), filterDefs: [search('Name, roll number or course')],
    empty: 'No student is below the required attendance.' }).card],
  faculty: ['Faculty', () => listCard({
    caption: 'Attendance submission by faculty', path: '/hod/faculty-reports', filters: chosen, filterDefs: [search('Name or faculty ID')], empty: 'No faculty match.',
    columns: [
      { label: 'Faculty', cell: (f) => [f.fullName, h('div', { class: 'muted small' }, `${f.facultyCode}, ${f.departmentCode}`)] }, { label: 'Courses', cell: (f) => f.courses },
      { label: 'Submitted', cell: (f) => [f.submitted, f.late > 0 && h('div', { class: 'muted small' }, `${f.late} after the day of class`)] },
      { label: 'Not submitted', cell: (f) => (f.unsubmitted ? badge(f.unsubmitted, 'bad') : 'None') },
      { label: 'Last submitted', cell: (f) => formatDateTime(f.lastSubmittedAt) }] }).card],
};

export function departmentView({ user, param }) {
  const current = DEPARTMENT[param ?? ''] ? param ?? '' : '';
  const isAdmin = user.roles.includes('ADMIN');
  if (!isAdmin) chosen.departmentId = '';
  const body = h('div', {}, DEPARTMENT[current][1]());
  return [
    pageHead('Department attendance'),
    h('nav', { class: 'tabs', 'aria-label': 'Department' }, Object.entries(DEPARTMENT).map(([key, [title]]) =>
      h('a', { href: `#/department${key && `/${key}`}`, 'aria-current': key === current ? 'page' : null }, title))),
    filterBar(chosen, [bySemester, isAdmin && byDepartment].filter(Boolean),
      () => body.replaceChildren(DEPARTMENT[current][1]())),
    ['students', 'below'].includes(current) && h('p', { class: 'muted small' }, 'Students in the department’s courses, and the department’s own students in any course.'),
    body,
  ].filter(Boolean);
}

// ---- One course

export function statisticsView({ param: id }) {
  const path = `/course-offerings/${id}`;
  const { region, reload } = asyncRegion(() => api.get(`${path}/statistics`), ({ data: { course: c, semester, ...trend } }) => [
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, `${courseCode(c)} ${c.courseName}`), h('p', { class: 'muted' }, [termName(semester), ...c.facultyNames].join(', '))),
      h('div', { class: 'actions' }, h('a', { class: 'btn', href: `#/reports/course/${id}` }, 'Report'), h('a', { class: 'btn', href: `#/offerings/${id}` }, 'Classes and registrations'))),
    tiles([{ label: 'Attendance', value: percentText(c.percentage), note: `${c.requiredPercent}% required` },
      { label: 'Classes held', value: c.classes, note: `${c.cancelled} cancelled${c.lastClassDate ? `, last on ${formatDate(c.lastClassDate)}` : ''}` },
      { label: 'Students below required', value: c.below, bad: c.below > 0, note: `Of ${c.students}` },
      { label: 'Classes without attendance', value: c.unsubmitted, bad: c.unsubmitted > 0, href: `#/unsubmitted/${id}` }]),
    trendCard(trend),
  ]);
  reload();
  return [region, h('h2', {}, 'Students'), listCard({
    caption: 'Students', path: `${path}/students`, columns: studentColumns(false), empty: 'No students match.',
    filterDefs: [search('Name or roll number'), { name: 'standing', label: 'Standing', options: STANDING_OPTIONS }] }).card];
}

// ---- Classes without attendance

/** Rows of GET /attendance/unsubmitted, each with what this user can do about it. */
export const unsubmittedColumns = (user, { mine }) => [
  { label: 'Class', cell: (r) => [`${formatDate(r.classDate)}, ${r.startTime}`, r.sessionId && h('div', { class: 'muted small' }, 'Opened, not submitted')] },
  { label: 'Course', cell: (r) => [courseCode(r), h('div', { class: 'muted small' }, r.courseName)] },
  !mine && { label: 'Faculty', cell: (r) => r.facultyNames.join(', ') || 'None on that date' },
  (mine || user.roles.includes('ADMIN')) && { label: 'Actions', cell: (r) => (r.needsAdmin && !user.roles.includes('ADMIN')
    ? h('span', { class: 'muted small' }, 'Too long ago. Ask an administrator.')
    : button(r.sessionId ? 'Continue' : 'Take attendance', async (event) => {
      event.target.disabled = true;
      try {
        if (r.sessionId) window.location.hash = `#/sessions/${r.sessionId}`;
        else await startClass({ offeringId: r.offeringId, slotId: r.slotId, classDate: r.classDate });
      } catch (err) { toast(err.message); }
      event.target.disabled = false;
    }, { label: `Take attendance for ${r.courseCode} on ${formatDate(r.classDate)}` })) },
].filter(Boolean);

export function unsubmittedView({ user, param }) {
  const mine = param === 'mine';
  const isAdmin = user.roles.includes('ADMIN');
  return [
    pageHead('Classes without attendance'),
    h('p', { class: 'muted' }, 'Classes in the timetable that have ended with nothing recorded, and classes that were opened but never submitted. If a class was not held, open it and cancel it.'),
    listCard({
      caption: 'Classes without attendance', path: '/attendance/unsubmitted', empty: 'Every class has its attendance.',
      filters: mine ? { mine: true } : param ? { offeringId: param } : { semesterId: chosen.semesterId, departmentId: isAdmin ? chosen.departmentId : '' },
      filterDefs: param ? [] : [bySemester, isAdmin && byDepartment].filter(Boolean), columns: unsubmittedColumns(user, { mine }),
    }).card,
  ];
}
