import { api, query } from '../api.js';
import { listCard } from '../crud.js';
import {
  asyncRegion, badge, button, confirmDialog, field, formatDate, formatDateTime, formDialog, h, input, openDialog,
  pageHead, reasonDialog, select, table, toast,
} from '../dom.js';
import { ATTENDANCE, semesterOptions } from '../options.js';
import { showCode } from './qr.js';

const STATUS = { OPEN: ['Not submitted', ''], SUBMITTED: ['Submitted', 'good'], CANCELLED: ['Cancelled', 'bad'] };
const indiaToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const shift = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const courseName = (s) => `${s.courseCode}${s.section ? ` (${s.section})` : ''}`;
const openSession = (id) => { window.location.hash = `#/sessions/${id}`; };

/** Creates the class and opens it. A holiday asks first; a class that already exists is just opened. */
export async function startClass(body) {
  try {
    openSession((await api.post('/attendance/sessions', body)).data.id);
  } catch (err) {
    if (err.details?.sessionId) openSession(err.details.sessionId);
    else if (err.details?.confirmable) {
      confirmDialog('Class on this day?', err.message, { confirm: 'Yes, it was held', onConfirm: () => startClass({ ...body, confirmDay: true }) });
    } else throw err;
  }
}

/** A class outside the timetable. Without an offering, the user picks one of theirs. */
export async function addClass({ offeringId, date = indiaToday() }) {
  let types;
  let offerings = [];
  try {
    types = (await api.get('/class-types?active=true&pageSize=100')).data;
    if (!offeringId) {
      offerings = (await api.get('/faculty/me/courses')).data
        .filter((o) => o.finalizedAt && o.status === 'ACTIVE' && o.semesterStart <= date && o.semesterEnd >= date);
      if (!offerings.length) { toast('None of your courses with finalised registrations run on this date.'); return; }
    }
  } catch (err) { toast(err.message); return; }
  formDialog('Record a class', {
    submit: 'Continue', intro: 'For an extra class or one that is not in the timetable.',
    onSubmit: (data) => startClass({
      offeringId: offeringId ?? data.get('offeringId'), classDate: data.get('classDate'), startTime: data.get('startTime'),
      endTime: data.get('endTime'), classTypeId: data.get('classTypeId'), topic: data.get('topic'),
    }),
  }, !offeringId && field('Course', select('offeringId', offerings.map((o) => [o.id, `${courseName(o)} ${o.courseName}`]), String(offerings[0].id))),
  field('Date', input('classDate', { type: 'date', value: date, max: indiaToday() })),
  field('Starts', input('startTime', { type: 'time' })), field('Ends', input('endTime', { type: 'time' })),
  field('Type', select('classTypeId', types.map((t) => [t.id, t.name]), String((types.find((t) => t.code === 'THEORY') ?? types[0])?.id ?? ''))),
  field('Topic (optional)', input('topic', { maxlength: 300 })));
}

// ---- A faculty member's day

export function classesView({ param }) {
  const date = /^\d{4}-\d\d-\d\d$/.test(param ?? '') ? param : indiaToday();
  const go = (to) => { window.location.hash = `#/classes/${to}`; };
  const isFuture = date > indiaToday();
  const picker = input('date', { type: 'date', value: date, 'aria-label': 'Date' });
  picker.addEventListener('change', () => { if (picker.value) go(picker.value); });

  function action(c) {
    const s = c.session;
    if (s?.status === 'CANCELLED') return h('p', { class: 'small' }, `Cancelled: ${s.cancelReason}`);
    if (s) {
      return button(s.status === 'OPEN' ? 'Continue' : 'View', () => openSession(s.id), {
        kind: s.status === 'OPEN' ? 'primary' : '', label: `${s.status === 'OPEN' ? 'Continue' : 'View'} ${c.courseCode} at ${c.startTime}` });
    }
    if (isFuture) return '';
    if (!c.isFinalized) return h('p', { class: 'small muted' }, 'Registrations are not finalised yet.');
    return button('Take attendance', async (event) => {
      event.target.disabled = true;
      try { await startClass({ offeringId: c.offeringId, slotId: c.slotId, classDate: date }); } catch (err) { toast(err.message); }
      event.target.disabled = false;
    }, { kind: 'primary', label: `Take attendance for ${c.courseCode} at ${c.startTime}` });
  }

  const { region, reload } = asyncRegion(() => api.get(`/faculty/me/classes${query({ date })}`), ({ data }) => [
    ...data.notices.map((n) => h('p', { class: 'alert soft' }, n)),
    data.classes.length ? h('div', { class: 'grid' }, data.classes.map((c) => h('article', { class: 'card' },
      h('h3', {}, `${c.startTime} – ${c.endTime}`), h('p', {}, h('strong', {}, courseName(c)), ` ${c.courseName}`),
      h('p', { class: 'muted small' }, [c.classType, c.classroom && `Room ${c.classroom}`, !c.slotId && 'Extra class'].filter(Boolean).join(' · ')),
      c.session?.status === 'SUBMITTED' && h('p', {}, badge('Submitted', 'good'), ` ${c.session.attendedCount} of ${c.session.recordCount} attended`),
      action(c)))) : h('p', { class: 'state' }, 'You have no classes on this day.')]);
  reload();
  const waiting = asyncRegion(() => api.get('/attendance/unsubmitted?mine=true&pageSize=1'), ({ meta }) => (meta.total > 0
    ? h('p', { class: 'alert soft' }, h('a', { href: '#/unsubmitted/mine' }, meta.total === 1 ? '1 earlier class has no attendance yet' : `${meta.total} earlier classes have no attendance yet`)) : ''));
  waiting.region.append('');
  waiting.reload();
  return [
    pageHead('Take attendance', button('Record a class', () => addClass({ date: isFuture ? indiaToday() : date }))),
    h('div', { class: 'daybar' }, button('‹', () => go(shift(date, -1)), { label: 'Previous day' }), picker,
      button('›', () => go(shift(date, 1)), { label: 'Next day' }), date !== indiaToday() && button('Today', () => go(indiaToday()))),
    waiting.region, region,
  ];
}

// ---- Class history

export const sessionColumns = (withCourse = true) => [
  { label: 'Class', cell: (s) => [h('a', { href: `#/sessions/${s.id}` }, `${formatDate(s.classDate)}, ${s.startTime}`), h('div', { class: 'muted small' }, s.topic ?? s.classType)] },
  withCourse && { label: 'Course', cell: (s) => [courseName(s), h('div', { class: 'muted small' }, s.courseName)] },
  { label: 'Attended', cell: (s) => (s.status === 'SUBMITTED' ? `${s.attendedCount} of ${s.recordCount}` : '') },
  { label: 'Status', cell: (s) => [badge(...STATUS[s.status]), s.status === 'SUBMITTED' && s.isLocked && h('div', { class: 'muted small' }, 'Locked')] },
].filter(Boolean);

export function sessionsView({ param }) {
  if (param) return sessionPage(param);
  const { card } = listCard({
    caption: 'Classes', path: '/attendance/sessions', columns: sessionColumns(), empty: 'No classes match.',
    filterDefs: [{ name: 'q', label: 'Search', search: 'Course or topic' }, { name: 'semesterId', label: 'Semester', options: semesterOptions },
      { name: 'status', label: 'Status', options: Object.entries(STATUS).map(([k, [t]]) => [k, t]) }],
  });
  return [pageHead('Class history'), card];
}

// ---- One class: marking, then viewing and correcting

function sessionPage(id) {
  const path = `/attendance/sessions/${id}`;
  const { region, reload } = asyncRegion(async () => {
    const [{ data: session }, { data: students }] = await Promise.all([api.get(path), api.get(`${path}/roster`)]);
    const scans = session.can.submit ? (await api.get(`${path}/qr/claims`)).data : [];
    return { session, students, scans };
  }, ({ session, students, scans }) => [
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, `${courseName(session)} ${session.courseName}`),
      h('p', { class: 'muted' }, `${formatDate(session.classDate)}, ${session.startTime} – ${session.endTime}, ${session.classType}`, session.topic && `: ${session.topic}`)),
    h('div', { class: 'actions' }, sessionActions(session))),
    ...(session.can.submit ? marking(session, students, scans) : review(session, students)),
  ]);

  const act = (name, body) => api.post(`${path}/${name}`, body).then(reload);
  function sessionActions({ can }) {
    return [
      can.lock && button('Lock', () => confirmDialog('Lock attendance?', 'Nobody can change it until an administrator unlocks it.', { confirm: 'Lock', onConfirm: () => act('lock') })),
      can.unlock && button('Unlock', () => reasonDialog('Unlock attendance?', 'Assigned faculty can change it again.', { submit: 'Unlock', onSubmit: (reason) => act('unlock', { reason }) })),
      can.cancel && button('Cancel class', () => reasonDialog('Cancel this class?', 'A cancelled class does not count for anyone. This cannot be undone.', {
        submit: 'Cancel class', onSubmit: (reason) => act('cancel', { reason }) }), { kind: 'danger' }),
    ];
  }

  function marking(session, students, scans) {
    if (!students.length) return [h('p', { class: 'state' }, 'No students were registered on this date.')];
    // Marks survive a reload of the page, for example when a phone drops the tab.
    const key = `marks-${id}`;
    let saved = {};
    try { saved = JSON.parse(sessionStorage.getItem(key)) ?? {}; } catch { /* start afresh */ }
    let base = saved.base ?? session.defaultMark;
    const marks = new Map(students.map((s) => [s.studentId, session.statuses.includes(saved.marks?.[s.studentId]) ? saved.marks[s.studentId] : base]));
    const others = session.statuses.filter((s) => s !== 'PRESENT' && s !== 'ABSENT');
    const rows = new Map();
    const count = h('div', { class: 'counts', role: 'status' });
    const defaults = ['PRESENT', 'ABSENT'].map((status) => button(`All ${ATTENDANCE[status].toLowerCase()}`, () => {
      const isTouched = [...marks.values()].some((m) => m !== base);
      const apply = () => { base = status; students.forEach((s) => marks.set(s.studentId, status)); draw(); };
      if (!isTouched) apply();
      else confirmDialog(`Mark everyone ${ATTENDANCE[status].toLowerCase()}?`, 'This replaces the marks you have made.', { confirm: 'Replace', async onConfirm() { apply(); } });
    }));

    function set(studentId, status) { marks.set(studentId, status); draw(); }
    function draw() {
      const totals = {};
      for (const [studentId, status] of marks) {
        totals[status] = (totals[status] ?? 0) + 1;
        const { row, label } = rows.get(studentId);
        row.dataset.status = status;
        label.textContent = ATTENDANCE[status];
      }
      count.replaceChildren(h('strong', {}, `${totals.PRESENT ?? 0} present`), h('strong', {}, `${totals.ABSENT ?? 0} absent`),
        ...others.filter((s) => totals[s]).map((s) => h('span', {}, `${totals[s]} ${ATTENDANCE[s].toLowerCase()}`)));
      defaults.forEach((b, i) => b.setAttribute('aria-pressed', String(['PRESENT', 'ABSENT'][i] === base)));
      sessionStorage.setItem(key, JSON.stringify({ base, marks: Object.fromEntries(marks) }));
    }

    const list = h('ul', { class: 'marks' }, students.map((s) => {
      const label = h('span', { class: 'mark' });
      const row = h('li', {},
        h('button', { type: 'button', class: 'toggle', onClick: () => set(s.studentId, marks.get(s.studentId) === 'PRESENT' ? 'ABSENT' : 'PRESENT') },
          h('span', { class: 'person' }, h('strong', {}, s.rollNumber), ` ${s.fullName} `, h('span', { class: 'badge scan', hidden: true }, 'Scanned')), label),
        others.length > 0 && h('button', { type: 'button', class: 'more', 'aria-label': `Other statuses for ${s.fullName}`, onClick: () => openDialog(`${s.rollNumber} ${s.fullName}`, (close) =>
          h('div', { class: 'choices' }, session.statuses.map((status) => button(ATTENDANCE[status], () => { set(s.studentId, status); close(); })))) }, '⋯'));
      rows.set(s.studentId, { row, label });
      return row;
    }));

    // Scans fill in the marks; nothing is saved until the class is submitted. On duty and excused stay.
    const scanned = new Set(scans.map((s) => s.studentId));
    const fill = button('', () => {
      for (const [studentId, status] of marks) if (['PRESENT', 'ABSENT'].includes(status)) marks.set(studentId, scanned.has(studentId) ? 'PRESENT' : 'ABSENT');
      base = 'ABSENT';
      draw();
      toast('Marks filled in from the scans. Check them, then submit.');
    });
    function drawScans() {
      fill.hidden = !scanned.size;
      fill.textContent = `Fill in from ${scanned.size} ${scanned.size === 1 ? 'scan' : 'scans'}`;
      for (const [studentId, { row }] of rows) row.querySelector('.scan').hidden = !scanned.has(studentId);
    }
    const qr = session.classDate === indiaToday() && button('Show QR code', () => showCode(path, students.length, (claims) => {
      claims.forEach((s) => scanned.add(s.studentId));
      drawScans();
    }));

    const send = button('Submit', async () => {
      send.disabled = true;
      try {
        await api.post(`${path}/records`, { records: [...marks].map(([studentId, status]) => ({ studentId, status })) });
        sessionStorage.removeItem(key);
        toast('Attendance submitted.');
        reload();
      } catch (err) {
        toast(err.message);
        send.disabled = false;
        // The marks made so far are kept for everyone still on the list.
        if (['ROSTER_MISMATCH', 'ALREADY_SUBMITTED', 'SESSION_CANCELLED'].includes(err.code)) reload();
      }
    }, { kind: 'primary' });
    draw();
    drawScans();
    return [
      h('div', { class: 'defaults' }, defaults, qr, fill, h('span', { class: 'muted small' }, 'Tap a student to switch between present and absent.')),
      list, h('div', { class: 'submitbar' }, count, send),
    ];
  }

  function review(session, students) {
    const editable = session.can.edit;
    const statuses = session.statuses.map((s) => [s, ATTENDANCE[s]]);
    const change = (s) => formDialog(s.recordId ? 'Change attendance' : 'Add attendance', {
      intro: `${s.rollNumber} ${s.fullName}${s.recordId ? `, now ${ATTENDANCE[s.status].toLowerCase()}` : ''}. The reason, your name and the time are kept.`,
      async onSubmit(data) {
        const body = { status: data.get('status'), reason: data.get('reason') };
        if (s.recordId) await api.patch(`/attendance/records/${s.recordId}`, body);
        else await api.post(`${path}/missing-records`, { ...body, studentId: s.studentId });
        toast('Saved.');
        reload();
      },
    }, field('Status', select('status', statuses.filter(([v]) => v !== s.status), s.status === 'PRESENT' ? 'ABSENT' : 'PRESENT')), field('Reason', input('reason', { maxlength: 500 })));
    const isSubmitted = session.status === 'SUBMITTED';
    const missing = isSubmitted ? students.filter((s) => !s.recordId).length : 0;
    return [
      h('section', { class: 'card' }, h('p', {}, badge(...STATUS[session.status]), session.isLocked && isSubmitted && [' ', badge('Locked')]),
        session.submittedAt && h('p', {}, `${session.attendedCount} of ${session.recordCount} attended. Submitted by ${session.submittedByName}, ${formatDateTime(session.submittedAt)}.`),
        isSubmitted && !session.isLocked && session.autoLockAt && h('p', { class: 'muted small' }, `Locks on ${formatDateTime(session.autoLockAt)}.`),
        session.status === 'CANCELLED' && h('p', {}, `Cancelled by ${session.cancelledByName}: ${session.cancelReason}. This class does not count.`),
        session.status === 'OPEN' && h('p', { class: 'muted' }, 'Faculty have not submitted attendance for this class yet.')),
      missing > 0 && h('p', { class: 'alert soft' }, `${missing} registered ${missing === 1 ? 'student has' : 'students have'} no record for this class. It does not count for them.`),
      h('section', { class: 'card' }, table('Students', [
        { label: 'Student', cell: (s) => [s.fullName, h('div', { class: 'muted small' }, `${s.rollNumber}, ${s.departmentCode}`)] },
        { label: 'Status', cell: (s) => [s.status ? badge(ATTENDANCE[s.status], { PRESENT: 'good', ABSENT: 'bad' }[s.status]) : 'Not recorded',
          !s.onRoster && h('div', { class: 'muted small' }, 'No longer registered for this date')] },
        editable && { label: 'Actions', cell: (s) => button(s.recordId ? 'Change' : 'Add', () => change(s), { label: `${s.recordId ? 'Change' : 'Add'} attendance of ${s.fullName}` }) },
      ].filter(Boolean), students, 'No students were registered on this date.')),
    ].filter(Boolean);
  }

  reload();
  return [h('p', {}, h('a', { href: '#/sessions' }, '← Class history')), region];
}
