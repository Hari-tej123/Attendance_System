import { badge, formatDate, h, table } from './dom.js';
import { ATTENDANCE } from './options.js';

// Pieces shared by the dashboards. Every number comes from the server.

export const courseCode = (c) => `${c.courseCode}${c.section ? ` (${c.section})` : ''}`;
export const percentText = (p) => (p === null ? 'No classes yet' : `${p}%`);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const STANDING = { BELOW: ['Below required', 'bad'], WARNING: ['Close to the limit', 'warn'], GOOD: ['On track', 'good'], NO_CLASSES: ['No classes yet', ''] };
export const STANDING_OPTIONS = Object.entries(STANDING).map(([k, [t]]) => [k, t]);
export const standingBadge = (standing) => badge(...STANDING[standing]);

/** items: [{ label, value, note, href, bad }] */
export const tiles = (items) => h('div', { class: 'tiles' }, items.filter(Boolean).map(({ label, value, note, href, bad }) => {
  const content = [h('div', { class: 'muted small' }, label), h('div', { class: `value ${bad ? 'bad' : ''}` }, value), note && h('div', { class: 'small muted' }, note)];
  return href ? h('a', { class: 'card tile', href }, content) : h('div', { class: 'card tile' }, content);
}));

const TEXT = {
  GOOD: (a) => `Above the required ${a.requiredPercent}%`, WARNING: (a) => `Close to the required ${a.requiredPercent}%`,
  BELOW: (a) => `Below the required ${a.requiredPercent}%`,
};
export function attendanceSummary(a) {
  const notes = [a.excluded > 0 && `${a.excluded} not counted`, a.notRecorded > 0 && `${a.notRecorded} not recorded`].filter(Boolean).join(', ');
  if (a.standing === 'NO_CLASSES') return h('p', { class: 'muted' }, 'No classes yet', notes && ` (${notes})`);
  const bar = h('div', { class: 'bar', 'aria-hidden': 'true' }, h('div', { class: 'fill' }), h('div', { class: 'goal' }));
  bar.firstChild.style.width = `${a.percentage}%`;
  bar.lastChild.style.left = `${a.requiredPercent}%`;
  return h('div', { class: `standing ${a.standing.toLowerCase()}` },
    h('p', {}, h('strong', { class: 'percent' }, `${a.percentage}%`), ` ${a.attended} of ${a.total} classes`), bar,
    h('p', { class: 'small' }, TEXT[a.standing](a), notes && h('span', { class: 'muted' }, `. ${notes}`)));
}

/** How one class went for a student. */
export function markBadge(r) {
  if (r.isCancelled) return badge('Cancelled');
  if (!r.status) return badge('Not recorded');
  return [badge(ATTENDANCE[r.status], { ATTENDED: 'good', NOT_ATTENDED: 'bad' }[r.treatment]), r.treatment === 'EXCLUDED' && h('div', { class: 'muted small' }, 'Not counted')];
}

/** action adds a column, for example to ask for a correction. */
export const historyColumns = (withCourse = true, action = null) => [
  { label: 'Class', cell: (r) => [`${formatDate(r.classDate)}, ${r.startTime}`, h('div', { class: 'muted small' }, r.topic ?? r.classType)] },
  withCourse && { label: 'Course', cell: (r) => [courseCode(r), h('div', { class: 'muted small' }, r.courseName)] },
  { label: 'Attendance', cell: markBadge }, action,
].filter(Boolean);
export const historyTable = (rows, empty) => table('Classes', historyColumns(), rows, empty);
