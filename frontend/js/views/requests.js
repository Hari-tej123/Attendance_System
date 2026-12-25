import { api } from '../api.js';
import { listCard } from '../crud.js';
import {
  asyncRegion, badge, button, confirmDialog, downloadButton, field, formatDate, formatDateTime, formDialog, h, input, pageHead, select, textarea, toast,
} from '../dom.js';
import { ATTENDANCE } from '../options.js';
import { courseCode } from '../statistics.js';
import { attendanceTabs } from './student.js';

const OWN = '/students/me/attendance-requests';
const STATUS = {
  PENDING: ['Waiting for faculty', 'warn'], ESCALATED: ['Escalated', 'warn'], APPROVED: ['Approved', 'good'], REJECTED: ['Rejected', 'bad'], CANCELLED: ['Withdrawn', ''],
};
const statusFilter = { name: 'status', label: 'Status', options: Object.entries(STATUS).map(([k, [t]]) => [k, t]) };
const lower = (status) => ATTENDANCE[status].toLowerCase();
const classText = (r) => `${formatDate(r.classDate)}, ${r.startTime}`;

// ---- Asking, from the class history

function ask(row, onDone) {
  formDialog('Ask for a correction', {
    submit: 'Send request', intro: `${courseCode(row)}, ${classText(row)}. You are marked ${lower(row.status)}. The faculty of the course decide.`,
    async onSubmit(data) {
      const file = data.get('file');
      if (!file?.size) data.delete('file');
      data.set('sessionId', row.sessionId);
      await api.post(OWN, data);
      toast('Request sent.');
      onDone();
    },
  }, field('It should be', select('requestedStatus', Object.entries(ATTENDANCE).filter(([s]) => s !== row.status), row.status === 'PRESENT' ? 'ABSENT' : 'PRESENT')),
  field('Reason', textarea('reason', { maxlength: 1000 })),
  field('Document (optional)', input('file', { type: 'file', accept: '.pdf,.jpg,.jpeg,.png' }), { hint: 'PDF, JPG or PNG, up to 2 MB.' }));
}

/** A column for the student's own class history. */
export const correctionColumn = (onDone) => ({
  label: 'Correction',
  cell: (r) => (r.requestId ? h('a', { href: `#/my-requests/${r.requestId}` }, STATUS[r.requestStatus][0])
    : r.canRequest ? button('Ask', () => ask(r, onDone), { label: `Ask for a correction of ${r.courseCode}, ${classText(r)}` }) : ''),
});

// ---- Lists

const columns = (base, withStudent) => [
  { label: 'Class', cell: (r) => [h('a', { href: `${base}/${r.id}` }, classText(r)), h('div', { class: 'muted small' }, `${courseCode(r)} ${r.courseName}`)] },
  withStudent && { label: 'Student', cell: (r) => [r.studentName, h('div', { class: 'muted small' }, r.rollNumber)] },
  { label: 'Change', cell: (r) => `${ATTENDANCE[r.existingStatus]} to ${lower(r.requestedStatus)}` },
  { label: 'Sent', cell: (r) => formatDateTime(r.createdAt) },
  { label: 'Status', cell: (r) => badge(...STATUS[r.status]) },
].filter(Boolean);

export function myRequestsView({ param }) {
  if (param) return requestPage({ path: `${OWN}/${param}`, back: '#/my-requests', own: true });
  return [pageHead('My attendance'), attendanceTabs('/my-requests'),
    h('p', { class: 'muted' }, 'To ask for a correction, find the class under ', h('a', { href: '#/my-attendance' }, 'Calendar and history'), ' and choose Ask.'),
    listCard({ caption: 'Correction requests', path: OWN, columns: columns('#/my-requests'), filterDefs: [statusFilter], empty: 'You have no requests.' }).card];
}

export function requestsView({ param }) {
  if (param && param !== 'all') return requestPage({ path: `/attendance-requests/${param}`, back: '#/requests' });
  const all = param === 'all';
  const search = { name: 'q', label: 'Search', search: 'Student or course' };
  return [pageHead('Correction requests'),
    h('nav', { class: 'tabs', 'aria-label': 'Requests' }, [['', 'Waiting for me'], ['/all', 'All']].map(([path, text]) =>
      h('a', { href: `#/requests${path}`, 'aria-current': (path === '/all') === all ? 'page' : null }, text))),
    listCard({
      caption: 'Correction requests', path: '/attendance-requests', columns: columns('#/requests', true), filters: all ? {} : { waiting: true },
      filterDefs: all ? [search, statusFilter] : [search], empty: all ? 'No requests match.' : 'No requests are waiting for you.',
    }).card];
}

// ---- One request

function requestPage({ path, back, own = false }) {
  const { region, reload } = asyncRegion(() => api.get(path), ({ data: r }) => {
    const act = (method, name, body, message) => async () => { await api[method](`${path}/${name}`, body); toast(message); reload(); };
    const withNote = (title, intro, submit, run) => formDialog(title, { submit, intro, onSubmit: (data) => run(data.get('note')) }, field('Note', textarea('note', { maxlength: 1000 })));
    const decide = (decision, title, intro, submit) => withNote(title, intro, submit, (note) => act('patch', 'review', { decision, note }, `Request ${decision.toLowerCase()}.`)());
    const pass = (title, intro) => withNote(title, `${intro} The HOD decides, or an administrator if the HOD teaches this course.`, 'Escalate', (note) => act('post', 'escalate', { note }, 'Request escalated.')());
    const changed = r.currentStatus !== r.existingStatus && r.status !== 'APPROVED';
    return [
      pageHead(own ? 'Correction request' : r.studentName, badge(...STATUS[r.status])),
      h('section', { class: 'card' }, h('dl', {}, [
        !own && ['Roll number', h('a', { href: `#/student/${r.studentId}/${r.offeringId}` }, r.rollNumber)],
        ['Course', `${courseCode(r)} ${r.courseName}`],
        ['Class', own ? classText(r) : h('a', { href: `#/sessions/${r.sessionId}` }, classText(r))],
        ['Marked', [ATTENDANCE[r.existingStatus], changed && h('span', { class: 'muted' }, ` (now ${lower(r.currentStatus)})`)]],
        ['Asked for', ATTENDANCE[r.requestedStatus]], ['Reason', r.reason],
        r.documentName && ['Document', downloadButton(r.documentName, `${path}/document`, { label: `Download ${r.documentName}` })],
        r.sessionStatus === 'CANCELLED' && ['Note', 'This class was cancelled and does not count.'],
      ].filter(Boolean).map(([term, value]) => [h('dt', {}, term), h('dd', {}, value)])),
      h('div', { class: 'actions top' },
        r.can.review && button('Approve', () => decide('APPROVED', 'Approve this request?', `The record changes to ${lower(r.requestedStatus)}. Your note and name are kept.`, 'Approve'), { kind: 'primary' }),
        r.can.review && button('Reject', () => decide('REJECTED', 'Reject this request?', 'The student sees your note.', 'Reject'), { kind: 'danger' }),
        own ? r.can.escalate && button('Escalate', () => pass('Escalate this request?', 'You can do this once, and the decision is then final.'))
          : r.can.escalate && button('Escalate', () => pass('Escalate this request?', 'Someone else then decides instead of you.')),
        r.can.cancel && button('Withdraw request', () => confirmDialog('Withdraw this request?', 'Your attendance stays as it is.', { confirm: 'Withdraw', onConfirm: act('post', 'cancel', undefined, 'Request withdrawn.') })))),
      h('section', { class: 'card' }, h('h2', {}, 'History'), h('ol', { class: 'timeline' }, r.history.map((x) => h('li', {},
        h('strong', {}, x.fromStatus ? STATUS[x.toStatus][0] : 'Sent'), h('div', { class: 'muted small' }, `${x.actorName ?? 'Automatic'}, ${formatDateTime(x.createdAt)}`),
        x.fromStatus && x.note && h('div', {}, x.note))))),
    ];
  });
  reload();
  return [h('p', {}, h('a', { href: back }, '← Correction requests')), region];
}
