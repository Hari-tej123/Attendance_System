import { api, query } from '../api.js';
import { filterBar } from '../crud.js';
import { asyncRegion, downloadButton, field, formatDate, h, pager, pageHead, select, table } from '../dom.js';
import { departmentOptions, offeringOptions, semesterOptions, termName, yearOptions } from '../options.js';
import { markBadge, percentText, plural, standingBadge } from '../statistics.js';
import { attendanceTabs } from './student.js';

const PERIOD = [{ name: 'academicYearId', label: 'Academic year', options: yearOptions, all: 'Any' }, { name: 'semesterId', label: 'Semester', options: semesterOptions, all: 'Current or all' }];
const DATES = [{ name: 'from', label: 'From', type: 'date' }, { name: 'to', label: 'To', type: 'date' }];
const COURSE = { name: 'offeringId', label: 'Course', options: offeringOptions };
const DEPARTMENT = { name: 'departmentId', label: 'Department', options: departmentOptions };

const CELLS = {
  percent: percentText, date: formatDate, list: (v) => v.join(', '), standing: standingBadge,
  mark: (v, row) => markBadge(row),
};
const show = (row, { key, type }) => (CELLS[type] ? CELLS[type](row[key], row) : row[key] ?? '');

/** One report: filters, two download buttons and the table that the server describes. */
function report(path, filterDefs, fixed = {}) {
  const state = { ...fixed };
  let page = 1;
  const { region, reload } = asyncRegion(() => api.get(path + query({ ...state, page })), ({ data, meta }) => [
    h('h2', {}, data.title), h('p', { class: 'muted' }, `${data.period}, ${plural(meta.total, 'row')}`),
    table(data.title, data.columns.map((c) => ({ label: c.label, cell: (row) => show(row, c) })), data.rows, 'Nothing to report for these filters.'),
    pager(meta, (next) => { page = next; reload(); }) ?? '',
  ]);
  const download = (format, label) => downloadButton(label, () => path + query({ ...state, format }));
  reload();
  return [h('section', { class: 'card' }, filterBar(state, filterDefs, () => { page = 1; reload(); }),
    h('div', { class: 'actions' }, download('xlsx', 'Download Excel'), download('csv', 'Download CSV'))), h('section', { class: 'card report' }, region)];
}

const byView = { name: 'view', label: 'Show', options: [['classes', 'Class by class']], all: 'By course' };

const own = async (toOption) => [...new Map((await api.get('/students/me/attendance')).data.map(toOption))];
export const myReportView = () => [pageHead('My attendance'), attendanceTabs('/my-report'),
  ...report('/students/me/report', [byView,
    { ...PERIOD[1], all: 'Current', options: () => own((c) => [c.semesterId, termName(c)]) },
    { ...COURSE, options: () => own((c) => [c.offeringId, `${c.courseCode} ${c.courseName}`]) }, ...DATES])];

// ---- Staff

const REPORTS = {
  department: { title: 'Courses', permission: 'departments.monitor', build: (admin) => report('/reports/department', [...PERIOD, admin && DEPARTMENT, COURSE, ...DATES].filter(Boolean)) },
  defaulters: { title: 'Below required', build: (admin) => report('/reports/defaulters', [...PERIOD, admin && DEPARTMENT, COURSE, ...DATES].filter(Boolean)) },
  course: { title: 'Students of a course', build: (admin, id) => coursePicker(id) },
  trends: { title: 'Week by week', build: (admin) => report('/reports/attendance-trends', [{ name: 'by', label: 'Compare', options: [['month', 'Months']], all: 'Weeks' }, ...PERIOD, admin && DEPARTMENT, COURSE, ...DATES].filter(Boolean)) },
};

function coursePicker(id) {
  const { region, reload } = asyncRegion(offeringOptions, (options) => {
    if (!options.length) return h('p', { class: 'state' }, 'There are no courses to report on.');
    const menu = select('offeringId', [['', 'Choose…'], ...options], id ?? '');
    menu.addEventListener('change', () => { window.location.hash = `#/reports/course${menu.value && `/${menu.value}`}`; });
    return h('section', { class: 'card' }, field('Course', menu));
  });
  reload();
  return [region, ...(id ? report('/reports/course', DATES, { offeringId: id }) : [])];
}

export function reportsView({ user, param }) {
  const [name, id] = (param ?? '').split('/');
  if (name === 'student') return [h('p', {}, h('a', { href: `#/student/${id}` }, '← Student attendance')), pageHead('Student report'), ...report('/reports/student', [byView, ...PERIOD, COURSE, ...DATES], { studentId: id })];
  const allowed = Object.entries(REPORTS).filter(([, r]) => !r.permission || user.permissions.includes(r.permission));
  const [current, chosen] = allowed.find(([key]) => key === name) ?? allowed[0];
  return [pageHead('Reports'),
    h('nav', { class: 'tabs', 'aria-label': 'Reports' }, allowed.map(([key, r]) => h('a', { href: `#/reports/${key}`, 'aria-current': key === current ? 'page' : null }, r.title))),
    h('p', { class: 'muted small' }, 'For one student, open the student’s attendance page and choose Report.'),
    ...chosen.build(user.roles.includes('ADMIN'), id)];
}
