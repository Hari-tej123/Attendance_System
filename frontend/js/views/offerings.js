import { api, loadAll, query } from '../api.js';
import { editRecord, listCard } from '../crud.js';
import {
  asyncRegion, badge, button, field, form, formatDate, formatDateTime, formDialog, h, input, openDialog, pageHead,
  reasonDialog, select, table, toast, withException,
} from '../dom.js';
import { importDialog } from '../imports.js';
import {
  batchOptions, CATEGORIES, categoryName, courseOptions, departmentOptions, facultyOptions, openSemesterOptions, policyOptions,
  programmeOptions, semesterOptions, termName,
} from '../options.js';
import { addClass, sessionColumns } from './attendance.js';

const COMMON = [
  { name: 'batchId', label: 'Batch', type: 'select', options: batchOptions, optional: true, hint: 'A label only. Eligibility rules decide who can register.' },
  { name: 'section', label: 'Section or group', optional: true },
  { name: 'capacity', label: 'Seats', type: 'number' },
  { name: 'registrationOpensAt', label: 'Registration opens', type: 'datetime', optional: true, hint: 'The semester’s dates apply if left empty.' },
  { name: 'registrationClosesAt', label: 'Registration closes', type: 'datetime', optional: true },
  { name: 'deliveryMode', label: 'Delivery', type: 'select', options: [['OFFLINE', 'In person'], ['ONLINE', 'Online'], ['HYBRID', 'Hybrid']], initial: 'OFFLINE' },
  { name: 'requiresApproval', label: 'Student requests need approval', type: 'checkbox' },
  { name: 'policyId', label: 'Attendance policy', type: 'select', options: policyOptions, optional: true, emptyText: 'Institute default', createOnly: true },
  { name: 'policyId', label: 'Attendance policy', type: 'select', options: policyOptions, editOnly: true, hint: 'A change applies to attendance already recorded.' },
];
const CREATE = [
  { name: 'courseId', label: 'Course', type: 'select', options: courseOptions },
  { name: 'semesterId', label: 'Semester', type: 'select', options: openSemesterOptions },
  { name: 'departmentId', label: 'Offering department', type: 'select', options: departmentOptions, optional: true, emptyText: 'Same as the course' },
  ...COMMON,
];
const EDIT = [...COMMON, { name: 'status', label: 'Status', type: 'select', options: [['ACTIVE', 'Active'], ['CANCELLED', 'Cancelled']] }];
const STATUS = { PENDING: ['Waiting for approval', ''], ACTIVE: ['Registered', 'good'], REJECTED: ['Rejected', 'bad'], CANCELLED: ['Cancelled', ''], WITHDRAWN: ['Withdrawn', 'bad'] };

const title = (o) => `${o.courseCode}${o.section ? ` (${o.section})` : ''}`;
const state = (o) => (o.status === 'CANCELLED' ? badge('Cancelled', 'bad') : o.finalizedAt ? badge('Finalised', 'good') : badge('Open'));

export function offeringsView({ user, param }) {
  return param ? offeringPage(user, param) : offeringList(user);
}

function offeringList(user) {
  const canManage = user.permissions.includes('courses.manage');
  const list = listCard({
    caption: 'Course offerings', path: '/course-offerings', empty: 'No offerings match.',
    filterDefs: [{ name: 'q', label: 'Search', search: 'Course code or name' }, { name: 'semesterId', label: 'Semester', options: semesterOptions },
      canManage && { name: 'departmentId', label: 'Department', options: departmentOptions },
      { name: 'finalized', label: 'Registrations', options: [['false', 'Open'], ['true', 'Finalised']] }].filter(Boolean),
    columns: [
      { label: 'Course', cell: (o) => [h('a', { href: `#/offerings/${o.id}` }, title(o)), h('div', { class: 'muted small' }, o.courseName)] },
      { label: 'Semester', cell: (o) => termName(o) }, { label: 'Department', cell: (o) => o.departmentCode },
      { label: 'Faculty', cell: (o) => o.facultyNames.join(', ') || 'None yet' },
      { label: 'Seats', cell: (o) => [`${o.activeCount} of ${o.capacity}`, o.pendingCount > 0 && h('div', { class: 'muted small' }, `${o.pendingCount} waiting`)] },
      { label: 'Registrations', cell: state },
    ],
  });

  async function guarded(fn) {
    try { await fn(); } catch (err) { toast(err.message); }
  }
  const finalizeMany = () => guarded(async () => {
    const open = await loadAll('/course-offerings', { finalized: false, status: 'ACTIVE' });
    if (!open.length) { toast('Every offering is already finalised.'); return; }
    formDialog('Finalise registrations', {
      submit: 'Finalise', intro: 'Attendance can start once an offering is finalised. After that, only an administrator can change its registrations, with a reason. This cannot be undone.',
      async onSubmit(data) {
        const { data: result } = await api.post('/registrations/finalize', { offeringIds: data.getAll('offeringIds') });
        toast(`${result.finalized} offering(s) finalised.`);
        list.reload();
      },
    }, h('fieldset', {}, h('legend', {}, 'Offerings'), open.map((o) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', name: 'offeringIds', value: o.id }),
      h('span', {}, `${title(o)}, ${termName(o)}: ${o.activeCount} registered${o.pendingCount ? `, ${o.pendingCount} waiting for approval` : ''}`))),
    h('div', { class: 'error-text', 'data-error-for': 'offeringIds' })));
  });
  const importRegistrations = () => guarded(async () => importDialog({
    title: 'Import registrations', path: '/registrations/import', columns: ['roll_number', 'course_code'],
    optional: ['section', 'department_code', 'category', 'effective_from'], semesters: await openSemesterOptions(), onDone: () => list.reload(),
  }));

  return [
    pageHead('Course offerings', canManage && [
      button('Import registrations', importRegistrations), button('Finalise', finalizeMany),
      button('Add offering', () => editRecord({
        title: 'Add offering', path: '/course-offerings', fields: CREATE, onSaved: (o) => { window.location.hash = `#/offerings/${o.id}`; },
      }), { kind: 'primary' })]),
    list.card,
  ];
}

function ruleText(r) {
  const parts = [r.departmentCode && `${r.departmentCode} department`, r.programmeCode && `${r.programmeDepartmentCode} ${r.programmeCode}`, r.batchName,
    r.semesterNo && `semester ${r.semesterNo}`, r.section && `section ${r.section}`].filter(Boolean);
  return `${parts.join(', ') || 'Every student'}: counts as ${categoryName(r.category).toLowerCase()}`;
}

function offeringPage(user, id) {
  const canManage = user.permissions.includes('courses.manage');
  const canRegister = user.permissions.includes('registrations.manage');
  const canDecide = user.permissions.includes('registrations.decide');
  const path = `/course-offerings/${id}`;
  const refresh = () => { page.reload(); registrations.reload(); };

  const registrations = listCard({
    caption: 'Registrations', path: '/registrations', filters: { offeringId: id }, empty: 'No registrations match.',
    filterDefs: [{ name: 'q', label: 'Search', search: 'Roll number or name' },
      { name: 'status', label: 'Status', options: Object.entries(STATUS).map(([k, [t]]) => [k, t]) }],
    columns: [
      { label: 'Student', cell: (r) => [r.studentName, h('div', { class: 'muted small' }, `${r.rollNumber}, ${r.studentDepartmentCode}`)] },
      { label: 'Counts as', cell: (r) => categoryName(r.category) },
      { label: 'Status', cell: (r) => [badge(...STATUS[r.status]), h('div', { class: 'muted small' }, r.decisionNote ?? r.withdrawalReason ?? '')] },
      { label: 'Dates', cell: (r) => (r.effectiveFrom ? `From ${formatDate(r.effectiveFrom)}${r.effectiveTo ? ` until ${formatDate(r.effectiveTo)}` : ''}` : '') },
      (canRegister || canDecide) && { label: 'Actions', cell: registrationActions },
    ],
  });

  function registrationActions(r) {
    if (r.status === 'PENDING' && canDecide) {
      return h('div', { class: 'actions' },
        button('Approve', async (event) => {
          event.target.disabled = true;
          try {
            await api.post(`/registrations/${r.id}/decision`, { approve: true });
            toast(`${r.studentName} is registered.`);
            refresh();
          } catch (err) { toast(err.message); event.target.disabled = false; }
        }, { kind: 'primary', label: `Approve ${r.studentName}` }),
        button('Reject', () => reasonDialog('Reject request?', `${r.studentName} will see the reason.`, {
          submit: 'Reject', name: 'note',
          async onSubmit(note) { await api.post(`/registrations/${r.id}/decision`, { approve: false, note }); refresh(); },
        }), { kind: 'danger', label: `Reject ${r.studentName}` }));
    }
    if (r.status !== 'ACTIVE' || !canRegister) return '';
    return h('div', { class: 'actions' },
      button('Change', () => changeRegistration(r), { label: `Change registration of ${r.studentName}` }),
      button('Withdraw', () => formDialog('Withdraw student?', {
        submit: 'Withdraw', intro: `${r.studentName} leaves the roster from this date. Attendance already recorded stays.`,
        async onSubmit(data) {
          await api.post(`/registrations/${r.id}/withdraw`, { reason: data.get('reason'), effectiveDate: data.get('effectiveDate') || undefined });
          toast('Student withdrawn.');
          refresh();
        },
      }, field('Reason', input('reason', { maxlength: 500 })), field('First day off the roster', input('effectiveDate', { type: 'date' }), { hint: 'Today if left empty.' })),
      { kind: 'danger', label: `Withdraw ${r.studentName}` }));
  }

  function changeRegistration(r) {
    formDialog('Change registration', {
      intro: 'A changed start date does not add or remove attendance already recorded.',
      async onSubmit(data) {
        const body = { category: data.get('category'), effectiveFrom: data.get('effectiveFrom') || undefined, exceptionReason: data.get('exceptionReason') || undefined };
        await api.patch(`/registrations/${r.id}`, body);
        toast('Saved.');
        refresh();
      },
    }, field('Counts as', select('category', CATEGORIES, r.category)), field('First day on the roster', input('effectiveFrom', { type: 'date', value: r.effectiveFrom })),
    field('Reason', input('exceptionReason', { maxlength: 500 }), { hint: 'Needed once registrations are finalised.' }));
  }

  function registerOne() {
    formDialog('Register a student', {
      submit: 'Register',
      async onSubmit(data) {
        const roll = data.get('rollNumber').trim().toUpperCase();
        const { data: found } = await api.get(`/students${query({ q: roll })}`);
        const student = found.find((s) => s.rollNumber === roll);
        if (!roll || !student) throw new Error('No student has this roll number.');
        await withException(async (exception) => {
          await api.post('/registrations', { offeringId: id, studentId: student.id, effectiveFrom: data.get('effectiveFrom') || undefined, ...exception });
          toast(`${student.fullName} is registered.`);
          refresh();
        });
      },
    }, field('Roll number', input('rollNumber')), field('First day on the roster', input('effectiveFrom', { type: 'date' }),
      { hint: 'If left empty: the start of the semester, or today once finalised.' }));
  }

  function bulkRegister() {
    openDialog('Register eligible students', (close) => {
      const result = h('div', { 'aria-live': 'polite' }, h('p', { class: 'state' }, 'Loading…'));
      const reason = input('exceptionReason', { maxlength: 500 });
      async function preview() {
        const { data } = await api.post('/registrations/bulk', { offeringId: id, dryRun: true, exceptionReason: reason.value || undefined });
        if (!data.students.length) {
          result.replaceChildren(h('p', { class: 'state' }, 'No other students match the eligibility rules.'));
          return;
        }
        const boxes = data.students.map((s) => {
          const box = h('input', { type: 'checkbox', value: s.id, disabled: Boolean(s.problem) });
          box.checked = !s.problem;
          return h('label', { class: 'check' }, box, h('span', {}, `${s.rollNumber} ${s.fullName}`,
            h('span', { class: s.problem ? 'error-text' : 'muted small' }, s.problem ? ` ${s.problem.message}` : ` ${s.departmentCode}, semester ${s.semesterNo}`)));
        });
        const all = h('input', { type: 'checkbox' });
        all.checked = true;
        all.addEventListener('change', () => result.querySelectorAll('.pick input:not(:disabled)').forEach((b) => { b.checked = all.checked; }));
        result.replaceChildren(form({
          submit: 'Register chosen students',
          async onSubmit() {
            const studentIds = [...result.querySelectorAll('.pick input:checked')].map((b) => b.value);
            if (!studentIds.length) throw new Error('Choose at least one student.');
            const { data: saved } = await api.post('/registrations/bulk', { offeringId: id, studentIds, exceptionReason: reason.value || undefined });
            close();
            toast(`${saved.registered} students registered.`);
            refresh();
          },
        }, h('p', {}, `${data.seatsLeft} seats left, ${data.students.length} eligible students not registered yet.`),
        h('label', { class: 'check' }, all, h('strong', {}, 'All')), h('div', { class: 'pick' }, boxes)));
      }
      const show = () => preview().catch((err) => result.replaceChildren(h('p', { class: 'alert', role: 'alert' }, err.message)));
      show();
      return [field('Reason for an exception (optional)', reason, { hint: 'Needed after finalisation or to accept a timetable conflict.' }),
        h('div', { class: 'actions' }, button('Close', close), button('Check again', show)), result];
    });
  }

  async function editRules(rules) {
    let options;
    try {
      options = await Promise.all([departmentOptions(), programmeOptions(), batchOptions()]);
    } catch (err) { toast(err.message); return; }
    const [departments, programmes, batches] = options.map((o) => [['', 'Any'], ...o]);
    const row = (r = {}) => {
      const node = h('fieldset', { class: 'rule' }, h('legend', {}, 'Rule'),
        field('Counts as', select('category', CATEGORIES, r.category ?? 'CORE')), field('Department', select('departmentId', departments, String(r.departmentId ?? ''))),
        field('Programme', select('programmeId', programmes, String(r.programmeId ?? ''))), field('Batch', select('batchId', batches, String(r.batchId ?? ''))),
        field('Semester', select('semesterNo', [['', 'Any'], ...Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)])], String(r.semesterNo ?? ''))),
        field('Section', input('section', { value: r.section, placeholder: 'Any' })), button('Remove rule', () => node.remove(), { kind: 'danger' }));
      return node;
    };
    const holder = h('div', {}, (rules.length ? rules : [{}]).map(row));
    formDialog('Who can register?', {
      submit: 'Save rules', intro: 'A student who matches any rule is eligible. Without rules, an open elective is open to every other department and other courses to nobody.',
      async onSubmit() {
        const body = [...holder.querySelectorAll('.rule')].map((node) => Object.fromEntries(
          [...node.querySelectorAll('[name]')].map((n) => [n.name, n.value.trim()]).filter(([, v]) => v !== '')));
        await api.put(`${path}/eligibility-rules`, { rules: body });
        toast('Rules saved.');
        page.reload();
      },
    }, holder, h('p', {}, button('Add another rule', () => holder.append(row()))));
  }

  function assignmentActions(a) {
    if (!canManage || a.endDate) return '';
    return button('End', () => formDialog('End assignment?', {
      submit: 'End', intro: a.fullName,
      async onSubmit(data) { await api.post(`${path}/faculty/${a.id}/end`, { endDate: data.get('endDate') || undefined }); page.reload(); },
    }, field('First day without access', input('endDate', { type: 'date' }), { hint: 'Today if left empty.' })), { kind: 'danger', label: `End assignment of ${a.fullName}` });
  }

  const classes = listCard({ caption: 'Classes', path: '/attendance/sessions', filters: { offeringId: id }, columns: sessionColumns(false), empty: 'No classes recorded yet.' });

  const page = asyncRegion(() => api.get(path), ({ data: o }) => [
    pageHead(`${title(o)} ${o.courseName}`, canManage && button('Edit', () => editRecord({
      title: 'Edit offering', path: '/course-offerings', fields: EDIT, record: o, onSaved: page.reload,
    })), canRegister && !o.finalizedAt && button('Finalise', () => formDialog('Finalise registrations?', {
      submit: 'Finalise', intro: 'Attendance can start after this. Only an administrator can then change registrations, with a reason. This cannot be undone.',
      async onSubmit() { await api.post('/registrations/finalize', { offeringIds: [o.id] }); toast('Registrations finalised.'); page.reload(); },
    }))),
    h('section', { class: 'card' }, h('dl', {},
      ...[['Semester', termName(o)], ['Department', o.departmentName], ['Batch', o.batchName ?? 'Any'], ['Credits', o.credits],
        ['Seats', `${o.activeCount} registered, ${o.pendingCount} waiting, ${o.capacity} in total`],
        ['Registration', o.finalizedAt ? `Finalised on ${formatDateTime(o.finalizedAt)}` : o.opensAt ? `${formatDateTime(o.opensAt)} to ${formatDateTime(o.closesAt)}` : 'No dates set'],
        ['Student requests', o.requiresApproval ? 'Need approval' : 'Accepted at once'], ['Attendance policy', o.policyName], ['Status', state(o)],
      ].flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),
    h('section', { class: 'card' }, h('div', { class: 'page-head' }, h('h2', {}, 'Faculty'), canManage && button('Assign faculty', () => editRecord({
      title: 'Assign faculty', path: `${path}/faculty`, onSaved: page.reload,
      fields: [{ name: 'facultyId', label: 'Faculty member', type: 'select', options: facultyOptions },
        { name: 'startDate', label: 'From', type: 'date', optional: true, hint: 'The start of the semester if left empty.' },
        { name: 'endDate', label: 'Until', type: 'date', optional: true, hint: 'For a substitute: the first day without access.' }],
    }))), table('Faculty', [{ label: 'Name', cell: (a) => `${a.fullName} (${a.departmentCode})` },
      { label: 'Dates', cell: (a) => `From ${formatDate(a.startDate)}${a.endDate ? ` until ${formatDate(a.endDate)}` : ''}` },
      canManage && { label: 'Actions', cell: assignmentActions }].filter(Boolean), o.assignments, 'No faculty assigned yet.')),
    h('section', { class: 'card' }, h('div', { class: 'page-head' }, h('h2', {}, 'Who can register'), canManage && button('Edit rules', () => editRules(o.rules))),
      o.rules.length ? h('ul', {}, o.rules.map((r) => h('li', {}, ruleText(r))))
        : h('p', { class: 'muted' }, o.courseCategory === 'OPEN_ELECTIVE' ? 'Students of every other department.' : 'Nobody yet: add a rule.')),
  ]);
  page.reload();

  return [
    h('p', {}, h('a', { href: user.permissions.includes('faculty.self') && !canManage ? '#/teaching' : '#/offerings' }, '← Back')),
    page.region,
    h('div', { class: 'page-head' }, h('h2', {}, 'Registrations'), canRegister && h('div', { class: 'actions' },
      button('Register a student', registerOne), button('Register eligible students', bulkRegister, { kind: 'primary' }))),
    registrations.card,
    h('div', { class: 'page-head' }, h('h2', {}, 'Classes'), h('a', { href: `#/statistics/${id}` }, 'Attendance statistics'), user.permissions.includes('attendance.mark') && button('Record a class', () => addClass({ offeringId: id }))),
    classes.card,
  ];
}
