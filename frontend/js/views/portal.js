import { api } from '../api.js';
import { asyncRegion, badge, button, confirmDialog, formatDate, formatDateTime, h, pageHead, toast } from '../dom.js';
import { categoryName, termName } from '../options.js';

const STATUS = { PENDING: ['Waiting for approval', ''], ACTIVE: ['Registered', 'good'], REJECTED: ['Rejected', 'bad'], CANCELLED: ['Cancelled', ''], WITHDRAWN: ['Withdrawn', 'bad'] };
const sectionText = (c) => (c.section ? ` (${c.section})` : '');

export function myCoursesView() {
  const { region, reload } = asyncRegion(() => Promise.all([api.get('/students/me/courses'), api.get('/students/me/external-courses')]), ([{ data }, { data: external }]) => {
    if (!data.length && !external.length) return h('p', { class: 'state' }, 'You have no courses yet.');
    const groups = Map.groupBy(data, termName);
    return [...[...groups].map(([term, courses]) => h('section', {}, h('h2', {}, term), h('div', { class: 'grid' }, courses.map(courseCard)))),
      external.length > 0 && h('section', {}, h('h2', {}, 'External learning'), h('div', { class: 'grid' }, external.map((e) => h('article', { class: 'card' },
        h('h3', {}, e.title), h('p', { class: 'muted small' }, `${e.provider} ${e.code}, ${termName(e)}`),
        badge(e.status[0] + e.status.slice(1).toLowerCase(), e.status === 'COMPLETED' ? 'good' : ''),
        e.completedOn && h('p', { class: 'small' }, `Completed ${formatDate(e.completedOn)}${e.score === null ? '' : `, score ${e.score}`}`)))))].filter(Boolean);
  });

  function courseCard(r) {
    const canDrop = r.isOpen && r.category !== 'CORE' && ['PENDING', 'ACTIVE'].includes(r.status);
    return h('article', { class: 'card' }, h('h3', {}, `${r.courseCode}${sectionText(r)}`), h('p', {}, r.courseName),
      h('p', { class: 'muted small' }, `${categoryName(r.category)}, ${r.credits} credits${r.facultyNames.length ? `, ${r.facultyNames.join(', ')}` : ''}`),
      badge(...STATUS[r.status]), r.decisionNote && h('p', { class: 'small' }, r.decisionNote), r.effectiveTo && h('p', { class: 'small' }, `Until ${formatDate(r.effectiveTo)}`),
      canDrop && h('p', { class: 'actions top' }, button(r.status === 'PENDING' ? 'Cancel request' : 'Drop course', () => confirmDialog(
        r.status === 'PENDING' ? 'Cancel this request?' : 'Drop this course?', `${r.courseCode} ${r.courseName}. Your seat goes to someone else.`, {
          confirm: r.status === 'PENDING' ? 'Cancel request' : 'Drop', danger: true,
          async onConfirm() { await api.post(`/students/me/registrations/${r.id}/drop`); toast('Done.'); reload(); },
        }), { kind: 'danger', label: `Drop ${r.courseCode}` })));
  }

  reload();
  return [pageHead('My courses'), region];
}

export function registerView() {
  const { region, reload } = asyncRegion(() => api.get('/students/me/available-offerings'), ({ data }) => (!data.length
    ? h('p', { class: 'state' }, 'No courses are open for you to register right now.')
    : h('div', { class: 'grid' }, data.map((o) => {
      const blocked = o.conflictsWith.length ? `Clashes with ${o.conflictsWith.join(', ')} in your timetable` : o.seatsLeft === 0 ? 'No seats left' : null;
      return h('article', { class: 'card' }, h('h3', {}, `${o.courseCode}${sectionText(o)}`), h('p', {}, o.courseName),
        h('p', { class: 'muted small' }, `${categoryName(o.category)}, ${o.credits} credits, ${o.departmentCode}, ${termName(o)}`),
        o.facultyNames.length > 0 && h('p', { class: 'small' }, o.facultyNames.join(', ')),
        h('p', { class: 'small' }, `${o.seatsLeft} ${o.seatsLeft === 1 ? 'seat' : 'seats'} left. Closes ${formatDateTime(o.closesAt)}.`),
        blocked ? h('p', { class: 'error-text' }, blocked) : button(o.requiresApproval ? 'Request a seat' : 'Register', () => confirmDialog(
          o.requiresApproval ? 'Request this course?' : 'Register for this course?', `${o.courseCode} ${o.courseName}, ${o.credits} credits.${o.requiresApproval ? ' Faculty will review your request.' : ''}`, {
            confirm: o.requiresApproval ? 'Send request' : 'Register',
            async onConfirm() {
              const { data: r } = await api.post('/students/me/registrations', { offeringId: o.id });
              toast(r.status === 'PENDING' ? 'Request sent.' : `You are registered for ${o.courseCode}.`);
              reload();
            },
          }), { kind: 'primary', label: `Register for ${o.courseCode}` }));
    }))));
  reload();
  return [pageHead('Register for courses'), h('p', { class: 'muted' }, 'Electives, minor, honors and NPTEL courses you are eligible for. Core courses are added by the academic office.'), region];
}

export function teachingView() {
  const { region, reload } = asyncRegion(() => api.get('/faculty/me/courses'), ({ data }) => (!data.length
    ? h('p', { class: 'state' }, 'No courses are assigned to you yet.')
    : [...Map.groupBy(data, termName)].map(([term, offerings]) => h('section', {}, h('h2', {}, term), h('div', { class: 'grid' }, offerings.map((o) => h('article', { class: 'card' },
      h('h3', {}, h('a', { href: `#/offerings/${o.id}` }, `${o.courseCode}${sectionText(o)}`)), h('p', {}, o.courseName),
      h('p', { class: 'muted small' }, `${o.activeCount} students, ${o.departmentCode}`),
      o.pendingCount > 0 && badge(`${o.pendingCount} waiting for approval`))))))));
  reload();
  return [pageHead('My courses'), region];
}
