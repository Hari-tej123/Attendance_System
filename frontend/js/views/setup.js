import { api, loadAll } from '../api.js';
import { crudSection, editRecord } from '../crud.js';
import { asyncRegion, badge, button, confirmDialog, formatDate, formatDateTime, h, openDialog, pageHead, table } from '../dom.js';
import { WEEKDAYS } from '../fields.js';
import { ACTIVE, departmentOptions, programmeOptions, termName } from '../options.js';

const status = { label: 'Status', cell: (r) => (r.isActive ? badge('Active', 'good') : badge('Inactive', 'bad')) };
const isActive = { name: 'isActive', label: 'Active', type: 'checkbox', editOnly: true };
const activeFilter = { name: 'active', label: 'Status', options: ACTIVE };
const EVENTS = [['HOLIDAY', 'Holiday'], ['WORKING_DAY', 'Extra working day'], ['EXAM_PERIOD', 'Exam period']];
const yearOptions = async () => (await loadAll('/academic-years')).map((y) => [y.id, y.name]);

const eventFields = [
  { name: 'eventType', label: 'Type', type: 'select', options: EVENTS },
  { name: 'title', label: 'Title' },
  { name: 'startDate', label: 'First day', type: 'date' },
  { name: 'endDate', label: 'Last day', type: 'date' },
  { name: 'followsWeekday', label: 'Runs the timetable of', type: 'select', options: WEEKDAYS, optional: true, hint: 'Only for an extra working day.' },
];

function openCalendar(semester) {
  openDialog(`Calendar: ${termName(semester)}`, (close) => {
    const path = `/semesters/${semester.id}/calendar`;
    const { region, reload } = asyncRegion(() => api.get(path), ({ data }) => table('Calendar', [
      { label: 'Dates', cell: (e) => (e.startDate === e.endDate ? formatDate(e.startDate) : `${formatDate(e.startDate)} to ${formatDate(e.endDate)}`) },
      { label: 'Entry', cell: (e) => [e.title, h('div', { class: 'muted small' }, EVENTS.find(([c]) => c === e.eventType)[1],
        e.followsWeekday ? `, as ${WEEKDAYS[e.followsWeekday - 1][1]}` : '')] },
      { label: 'Actions', cell: (e) => h('div', { class: 'actions' },
        button('Edit', () => editRecord({ title: 'Edit calendar entry', path: '/calendar-events', fields: eventFields, record: e, onSaved: reload }), { label: `Edit ${e.title}` }),
        button('Remove', () => confirmDialog('Remove entry?', e.title, {
          confirm: 'Remove', danger: true, async onConfirm() { await api.remove(`/calendar-events/${e.id}`); reload(); },
        }), { kind: 'danger', label: `Remove ${e.title}` })) },
    ], data, 'No holidays or other entries yet.'));
    reload();
    return [region, h('div', { class: 'actions' }, button('Close', close),
      button('Add entry', () => editRecord({ title: 'Add calendar entry', path, fields: eventFields, onSaved: reload }), { kind: 'primary' }))];
  });
}

const TREATMENTS = [['ATTENDED', 'Counts as attended'], ['NOT_ATTENDED', 'Counts as missed'], ['EXCLUDED', 'Not counted'],
  ['OFF_ATTENDED', 'Not available (older ones count as attended)'], ['OFF_NOT_ATTENDED', 'Not available (older ones count as missed)'],
  ['OFF_EXCLUDED', 'Not available (older ones not counted)']];

const SECTIONS = {
  departments: { title: 'Departments', noun: 'department', path: '/departments', filterDefs: [activeFilter],
    fields: [{ name: 'code', label: 'Code', hint: 'Short and unique, such as CSE.' }, { name: 'name', label: 'Name' }, isActive],
    columns: [{ label: 'Code', cell: (r) => r.code }, { label: 'Name', cell: (r) => r.name }, status] },
  programmes: { title: 'Programmes', noun: 'programme', path: '/programmes', filterDefs: [{ name: 'departmentId', label: 'Department', options: departmentOptions }],
    fields: [{ name: 'departmentId', label: 'Department', type: 'select', options: departmentOptions }, { name: 'code', label: 'Code', hint: 'Such as BTECH.' },
      { name: 'name', label: 'Name' }, { name: 'durationSemesters', label: 'Number of semesters', type: 'number', initial: 8 }, isActive],
    columns: [{ label: 'Department', cell: (r) => r.departmentCode }, { label: 'Code', cell: (r) => r.code }, { label: 'Name', cell: (r) => r.name },
      { label: 'Semesters', cell: (r) => r.durationSemesters }, status] },
  batches: { title: 'Batches', noun: 'batch', path: '/batches', filterDefs: [{ name: 'programmeId', label: 'Programme', options: programmeOptions }],
    fields: [{ name: 'programmeId', label: 'Programme', type: 'select', options: programmeOptions }, { name: 'admissionYear', label: 'Admission year', type: 'number' },
      { name: 'name', label: 'Name', hint: 'Such as CSE 2026.' }, isActive],
    columns: [{ label: 'Name', cell: (r) => r.name }, { label: 'Programme', cell: (r) => `${r.departmentCode} ${r.programmeCode}` },
      { label: 'Admitted', cell: (r) => r.admissionYear }, status] },
  years: { title: 'Academic years', noun: 'academic year', path: '/academic-years',
    fields: [{ name: 'name', label: 'Name', hint: 'Such as 2026-2027.' }, { name: 'startDate', label: 'First day', type: 'date' }, { name: 'endDate', label: 'Last day', type: 'date' }],
    columns: [{ label: 'Name', cell: (r) => r.name }, { label: 'Dates', cell: (r) => `${formatDate(r.startDate)} to ${formatDate(r.endDate)}` }] },
  semesters: { title: 'Semesters', noun: 'semester', path: '/semesters',
    fields: [{ name: 'academicYearId', label: 'Academic year', type: 'select', options: yearOptions }, { name: 'term', label: 'Term', type: 'select', options: [['ODD', 'Odd'], ['EVEN', 'Even']] },
      { name: 'startDate', label: 'First day', type: 'date' }, { name: 'endDate', label: 'Last day', type: 'date' },
      { name: 'registrationOpensAt', label: 'Registration opens', type: 'datetime', optional: true }, { name: 'registrationClosesAt', label: 'Registration closes', type: 'datetime', optional: true },
      { name: 'status', label: 'Status', type: 'select', options: [['PLANNED', 'Planned'], ['ACTIVE', 'Active'], ['CLOSED', 'Closed']], initial: 'PLANNED', hint: 'A closed semester can no longer be changed by registration or timetable.' },
      { name: 'workingWeekdays', label: 'Working days', type: 'weekdays' }],
    columns: [{ label: 'Semester', cell: (r) => termName(r) }, { label: 'Dates', cell: (r) => `${formatDate(r.startDate)} to ${formatDate(r.endDate)}` },
      { label: 'Registration', cell: (r) => (r.registrationOpensAt ? `${formatDateTime(r.registrationOpensAt)} to ${formatDateTime(r.registrationClosesAt)}` : 'Not set') },
      { label: 'Status', cell: (r) => badge(r.status[0] + r.status.slice(1).toLowerCase(), r.status === 'ACTIVE' ? 'good' : '') }],
    rowActions: (r) => button('Calendar', () => openCalendar(r), { label: `Calendar of ${termName(r)}` }) },
  classrooms: { title: 'Classrooms', noun: 'classroom', path: '/classrooms', filterDefs: [{ name: 'q', label: 'Search', search: 'Room or building' }],
    fields: [{ name: 'code', label: 'Room' }, { name: 'building', label: 'Building', optional: true }, { name: 'capacity', label: 'Seats', type: 'number', optional: true }, isActive],
    columns: [{ label: 'Room', cell: (r) => r.code }, { label: 'Building', cell: (r) => r.building ?? '' }, { label: 'Seats', cell: (r) => r.capacity ?? '' }, status] },
  policies: { title: 'Attendance policies', noun: 'attendance policy', path: '/attendance-policies',
    fields: [{ name: 'name', label: 'Name' }, { name: 'requiredPercent', label: 'Required attendance (%)', type: 'number', initial: 75 },
      { name: 'warningPercent', label: 'Warn below (%)', type: 'number', initial: 80 },
      { name: 'defaultMark', label: 'Marking starts with everyone', type: 'select', options: [['PRESENT', 'Present'], ['ABSENT', 'Absent']], initial: 'PRESENT' },
      { name: 'onDuty', label: 'On duty', type: 'select', options: TREATMENTS, initial: 'ATTENDED' },
      { name: 'excused', label: 'Excused', type: 'select', options: TREATMENTS, initial: 'EXCLUDED' },
      { name: 'backdateLimitDays', label: 'Faculty can go back (days)', type: 'number', initial: 7 },
      { name: 'lockAfterHours', label: 'Locks after submission (hours)', type: 'number', optional: true, initial: 168, hint: '168 hours is 7 days. Leave empty to never lock automatically.' },
      { name: 'minClassesForAlert', label: 'Warn students after (classes)', type: 'number', initial: 5, hint: 'No warning is sent before this many classes count.' },
      { name: 'correctionWindowDays', label: 'Students can ask for a correction (days)', type: 'number', initial: 7 },
      { name: 'escalateAfterDays', label: 'Undecided requests go to the HOD after (days)', type: 'number', initial: 3 },
      { name: 'allowDocuments', label: 'Students can attach a document to a request', type: 'checkbox', initial: true },
      { name: 'qrTtlSeconds', label: 'QR codes expire after (seconds)', type: 'number', initial: 60, hint: 'From 15 to 900. The code on screen renews itself.' },
      { name: 'isDefault', label: 'Use for new offerings', type: 'checkbox' }, isActive],
    fromRecord(p) {
      const treatment = (status) => { const s = p.statuses.find((x) => x.status === status); return s.isEnabled ? s.treatment : `OFF_${s.treatment}`; };
      return { ...p, onDuty: treatment('ON_DUTY'), excused: treatment('EXCUSED') };
    },
    toBody({ onDuty, excused, lockAfterHours = null, ...rest }) {
      const status = (name, value) => ({ status: name, treatment: value.replace('OFF_', ''), isEnabled: !value.startsWith('OFF_') });
      return { ...rest, lockAfterHours, ...(onDuty && excused ? { statuses: [status('ON_DUTY', onDuty), status('EXCUSED', excused)] } : {}) };
    },
    columns: [{ label: 'Name', cell: (p) => [p.name, p.isDefault && h('div', { class: 'muted small' }, 'Default')] }, { label: 'Required', cell: (p) => `${p.requiredPercent}%` },
      { label: 'Warn below', cell: (p) => `${p.warningPercent}%` }, { label: 'Offerings', cell: (p) => p.offeringCount }, status] },
  'class-types': { title: 'Class types', noun: 'class type', path: '/class-types',
    fields: [{ name: 'code', label: 'Code' }, { name: 'name', label: 'Name' }, isActive],
    columns: [{ label: 'Code', cell: (r) => r.code }, { label: 'Name', cell: (r) => r.name }, status] },
};

export function setupView({ param }) {
  const current = SECTIONS[param] ? param : 'departments';
  const { add, card } = crudSection(SECTIONS[current]);
  return [
    pageHead('Setup', add),
    h('nav', { class: 'tabs', 'aria-label': 'Setup' }, Object.entries(SECTIONS).map(([key, s]) =>
      h('a', { href: `#/setup/${key}`, 'aria-current': key === current ? 'page' : null }, s.title))),
    card,
  ];
}
