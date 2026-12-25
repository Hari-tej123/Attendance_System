import { api, query } from '../api.js';
import { trendCard } from '../charts.js';
import { listCard } from '../crud.js';
import { asyncRegion, button, formatDate, h, pageHead } from '../dom.js';
import { ATTENDANCE, termName } from '../options.js';
import { attendanceSummary, courseCode, historyColumns, historyTable, plural } from '../statistics.js';

const courseCard = (c, base) => h('article', { class: 'card' },
  h('h3', {}, h('a', { href: `${base}/${c.offeringId}` }, courseCode(c))), h('p', {}, c.courseName), attendanceSummary(c));

// ---- The student's landing page

export function homeView({ user }) {
  const { region, reload } = asyncRegion(() => api.get('/students/me/dashboard'), ({ data }) => {
    if (!data.semester) return h('p', { class: 'state' }, 'No semester has been set up yet.');
    const below = data.courses.filter((c) => c.standing === 'BELOW');
    const close = data.courses.filter((c) => c.standing === 'WARNING');
    const warning = (courses, kind, text) => courses.length > 0 && h('div', { class: `alert ${kind}` }, h('strong', {}, text),
      h('ul', {}, courses.map((c) => h('li', {}, h('a', { href: `#/my-attendance/${c.offeringId}` }, `${courseCode(c)} ${c.courseName}`),
        `: ${c.percentage}%, ${c.requiredPercent}% required`))));
    return [
      h('p', { class: 'muted' }, termName(data.semester)),
      warning(below, '', `Your attendance is too low in ${plural(below.length, 'course')}`),
      warning(close, 'soft', `Your attendance is close to the limit in ${plural(close.length, 'course')}`),
      h('h2', {}, 'Today'),
      data.today.notice && h('p', { class: 'muted' }, data.today.notice),
      data.today.classes.length > 0 ? h('div', { class: 'grid' }, data.today.classes.map((s) => h('div', { class: 'slot' },
        h('strong', {}, `${s.startTime} – ${s.endTime}`), h('div', {}, `${courseCode(s)} ${s.courseName}`),
        h('div', { class: 'muted small' }, [s.classType, s.classroom && `Room ${s.classroom}`].filter(Boolean).join(' · ')))))
        : !data.today.notice && h('p', { class: 'muted' }, 'You have no classes today.'),
      h('h2', {}, 'My attendance'),
      data.courses.length ? h('div', { class: 'grid' }, data.courses.map((c) => courseCard(c, '#/my-attendance')))
        : h('p', { class: 'state' }, 'You have no courses this semester yet.'),
      data.courses.length > 0 && h('section', { class: 'card' }, h('h2', {}, 'Latest classes'), historyTable(data.recent, 'No classes yet.'),
        h('p', { class: 'actions top' }, h('a', { href: '#/my-attendance' }, 'Calendar and full history'))),
    ].filter(Boolean);
  });
  reload();
  return [pageHead(`Hello, ${user.fullName}`), region];
}

// ---- Calendar, history and exemptions

const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const move = (month, by) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };

function calendarCard(path) {
  let month = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7); // now, in India
  const heading = h('h2', { 'aria-live': 'polite' });
  const go = (by) => { month = move(month, by); reload(); };

  const { region, reload } = asyncRegion(() => {
    heading.textContent = monthName.format(new Date(`${month}-01T00:00:00Z`));
    return api.get(`${path}/calendar${query({ month })}`);
  }, ({ data }) => {
    const byDate = Map.groupBy(data.classes, (r) => r.classDate);
    const detail = h('div', { 'aria-live': 'polite' }, h('p', { class: 'muted small' }, data.classes.length ? 'Choose a day to see its classes. The numbers show classes attended out of classes counted.' : 'No classes were recorded this month.'));
    const days = new Date(Date.UTC(Number(data.month.slice(0, 4)), Number(data.month.slice(5)), 0)).getUTCDate();
    const blanks = (new Date(`${data.month}-01T00:00:00Z`).getUTCDay() + 6) % 7; // weeks start on Monday
    const cells = Array.from({ length: days }, (_, i) => {
      const date = `${data.month}-${String(i + 1).padStart(2, '0')}`;
      const classes = byDate.get(date) ?? [];
      const event = data.events.find((e) => e.startDate <= date && date <= e.endDate);
      const counted = classes.filter((r) => !r.isCancelled && ['ATTENDED', 'NOT_ATTENDED'].includes(r.treatment));
      const attended = counted.filter((r) => r.treatment === 'ATTENDED').length;
      const text = counted.length ? `${attended}/${counted.length}` : classes.length ? '–' : '';
      if (!classes.length) return h('div', { class: `day ${event ? 'off' : ''}`, title: event?.title }, h('span', {}, i + 1), event && h('span', { class: 'event' }, event.title));
      return h('button', {
        type: 'button', class: `day ${!counted.length ? '' : attended === counted.length ? 'all' : 'some'}`,
        'aria-label': `${formatDate(date)}: ${counted.length ? `${attended} of ${counted.length} attended` : 'nothing counted'}${event ? `, ${event.title}` : ''}`,
        onClick: (e) => {
          region.querySelectorAll('.day[aria-pressed]').forEach((d) => d.removeAttribute('aria-pressed'));
          e.currentTarget.setAttribute('aria-pressed', 'true');
          detail.replaceChildren(h('h3', {}, formatDate(date)), historyTable([...classes].reverse(), ''));
        },
      }, h('span', {}, i + 1), h('strong', {}, text));
    });
    return [h('div', { class: 'month' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('div', { class: 'weekday' }, d)),
      Array.from({ length: blanks }, () => h('div', {})), cells), detail];
  });
  reload();
  return h('section', { class: 'card' }, h('div', { class: 'daybar' }, button('‹', () => go(-1), { label: 'Previous month' }), heading, button('›', () => go(1), { label: 'Next month' })), region);
}

const historyCard = (path, { withCourse = true, filters } = {}) => listCard({
  caption: 'Classes', path: `${path}/history`, filters, columns: historyColumns(withCourse), empty: 'No classes match.',
  filterDefs: [{ name: 'status', label: 'Attendance', options: Object.entries(ATTENDANCE) }],
}).card;

function tabs(current) {
  return h('nav', { class: 'tabs', 'aria-label': 'Attendance' }, [['', 'Calendar and history'], ['/exemptions', 'Exemptions']].map(([path, text]) =>
    h('a', { href: `#/my-attendance${path}`, 'aria-current': path === current ? 'page' : null }, text)));
}

export function myAttendanceView({ param }) {
  const path = '/students/me/attendance';
  if (param === 'exemptions') {
    return [pageHead('My attendance'), tabs('/exemptions'),
      h('p', { class: 'muted' }, 'Classes you were excused from, or missed because you were on duty for the institute.'),
      listCard({ caption: 'Exemptions', path: `${path}/history`, filters: { exempt: true }, columns: historyColumns(), empty: 'You have no exemptions.' }).card];
  }
  if (param) return coursePage(path, param, '#/my-attendance', 'My attendance');
  return [pageHead('My attendance'), tabs(''), calendarCard(path), h('h2', {}, 'History'), historyCard(path)];
}

// ---- One course of one student, for the student or for staff

function coursePage(path, offeringId, back, backText) {
  const { region, reload } = asyncRegion(() => api.get(`${path}/${offeringId}`), ({ data }) => [
    pageHead(`${courseCode(data.course)} ${data.course.courseName}`), h('p', { class: 'muted' }, termName(data.course)),
    h('section', { class: 'card' }, attendanceSummary(data.course)), trendCard(data),
    h('h2', {}, 'Classes'), historyCard(path, { withCourse: false, filters: { offeringId } }),
  ]);
  reload();
  return [h('p', {}, h('a', { href: back }, `← ${backText}`)), region];
}

export function studentView({ param }) {
  const [id, offeringId] = (param ?? '').split('/');
  const path = `/students/${id}/attendance`;
  if (offeringId) return coursePage(path, offeringId, `#/student/${id}`, 'All courses of this student');
  const { region, reload } = asyncRegion(() => api.get(path), ({ data: { student: s, courses } }) => [
    pageHead(s.fullName), h('p', { class: 'muted' }, `${s.rollNumber}, ${s.batchName}, ${s.departmentCode}, semester ${s.currentSemesterNo}${s.section ? `, section ${s.section}` : ''}`),
    ...(courses.length ? [...Map.groupBy(courses, termName)].map(([term, list]) => h('section', {}, h('h2', {}, term), h('div', { class: 'grid' }, list.map((c) => courseCard(c, `#/student/${id}`)))))
      : [h('p', { class: 'state' }, 'This student has no courses yet.')]),
    courses.length > 0 && calendarCard(path),
  ].filter(Boolean));
  reload();
  return [region];
}
