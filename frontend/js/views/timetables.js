import { api, loadAll } from '../api.js';
import { editRecord } from '../crud.js';
import { asyncRegion, badge, button, confirmDialog, field, formatDate, formDialog, h, input, pageHead, select, table, toast } from '../dom.js';
import { WEEKDAYS } from '../fields.js';
import { departmentOptions, openSemesterOptions, termName } from '../options.js';

/** Classes grouped by day: columns on a wide screen, a list on a phone. */
function week(slots, actions) {
  if (!slots.length) return h('p', { class: 'state' }, 'No classes scheduled.');
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // the date in India
  return h('div', { class: 'week' }, WEEKDAYS.map(([day, name]) => {
    const list = slots.filter((s) => s.weekday === day);
    return list.length > 0 && h('section', { class: 'day' }, h('h3', {}, name), list.map((s) => h('article', { class: 'slot' },
      h('strong', {}, `${s.startTime} – ${s.endTime}`),
      h('div', {}, `${s.courseCode}${s.section ? ` (${s.section})` : ''}`), h('div', { class: 'small' }, s.courseName),
      h('div', { class: 'muted small' }, [s.classType, s.classroom && `Room ${s.classroom}`, s.facultyNames.join(', ')].filter(Boolean).join(' · ')),
      s.effectiveFrom > today && h('div', { class: 'small' }, `From ${formatDate(s.effectiveFrom)}`),
      s.effectiveTo && h('div', { class: 'small' }, `Until ${formatDate(s.effectiveTo)}`),
      actions?.(s))));
  }));
}

export const myTimetableView = (path) => () => {
  const { region, reload } = asyncRegion(() => api.get(path), ({ data }) => [
    data.semester ? h('p', { class: 'muted' }, termName(data.semester)) : '',
    data.semester ? week(data.slots) : h('p', { class: 'state' }, 'There is no current semester.')]);
  reload();
  return [pageHead('My timetable'), region];
};

export function timetablesView({ user, param }) {
  const canManage = user.permissions.includes('timetable.manage');
  return param ? timetablePage(param, canManage) : timetableList(canManage);
}

function timetableList(canManage) {
  const { region, reload } = asyncRegion(() => api.get('/timetables'), ({ data }) => table('Timetables', [
    { label: 'Department', cell: (t) => h('a', { href: `#/timetables/${t.id}` }, t.departmentName) }, { label: 'Semester', cell: termName },
    { label: 'Classes', cell: (t) => t.slotCount }, { label: 'Status', cell: (t) => (t.status === 'PUBLISHED' ? badge('Published', 'good') : badge('Draft')) },
  ], data, 'No timetables yet.'));
  reload();
  return [pageHead('Timetables', canManage && button('Add timetable', () => editRecord({
    title: 'Add timetable', path: '/timetables', onSaved: (t) => { window.location.hash = `#/timetables/${t.id}`; },
    fields: [{ name: 'semesterId', label: 'Semester', type: 'select', options: openSemesterOptions }, { name: 'departmentId', label: 'Department', type: 'select', options: departmentOptions }],
  }), { kind: 'primary' })), h('section', { class: 'card' }, region)];
}

function timetablePage(id, canManage) {
  const path = `/timetables/${id}`;
  const { region, reload } = asyncRegion(() => api.get(path), ({ data: t }) => {
    const published = t.status === 'PUBLISHED';
    const blocking = t.conflicts.filter((c) => c.blocking);
    const warnings = t.conflicts.filter((c) => !c.blocking);
    const list = (items) => h('ul', {}, items.map((c) => h('li', {}, c.message)));
    return [
      pageHead(`${t.departmentCode} timetable`, canManage && button('Add class', () => editSlot(t, null)),
        canManage && !published && button('Publish', () => confirmDialog('Publish timetable?', 'Students and faculty will see it. Later changes take effect from a date you choose.', {
          confirm: 'Publish', async onConfirm() { await api.post(`${path}/publish`); toast('Timetable published.'); reload(); },
        }), { kind: 'primary' })),
      h('p', { class: 'muted' }, `${termName(t)} `, published ? badge('Published', 'good') : badge('Draft')),
      blocking.length > 0 && h('div', { class: 'alert' }, h('strong', {}, 'Fix these before publishing'), list(blocking)),
      warnings.length > 0 && h('div', { class: 'alert soft' }, h('strong', {}, 'Students with overlapping classes'), list(warnings)),
      week(t.slots, canManage ? (s) => h('div', { class: 'actions' },
        button('Edit', () => editSlot(t, s), { label: `Edit ${s.courseCode} at ${s.startTime}` }),
        button('Remove', () => removeSlot(t, s), { kind: 'danger', label: `Remove ${s.courseCode} at ${s.startTime}` })) : null),
    ].filter(Boolean);
  });

  function removeSlot(t, s) {
    const what = `${s.courseCode}, ${WEEKDAYS[s.weekday - 1][1]} ${s.startTime}`;
    if (t.status === 'DRAFT') {
      confirmDialog('Remove class?', what, { confirm: 'Remove', danger: true, async onConfirm() { await api.post(`${path}/slots/${s.id}/remove`, {}); reload(); } });
      return;
    }
    formDialog('Stop this class?', {
      submit: 'Stop', intro: what,
      async onSubmit(data) { await api.post(`${path}/slots/${s.id}/remove`, { endDate: data.get('endDate') || undefined }); reload(); },
    }, field('First day it no longer runs', input('endDate', { type: 'date' }), { hint: 'Today if left empty.' }));
  }

  async function editSlot(t, s) {
    let options;
    try {
      options = await Promise.all([loadAll('/course-offerings', { semesterId: t.semesterId, departmentId: t.departmentId, status: 'ACTIVE' }),
        loadAll('/class-types', { active: true }), loadAll('/classrooms', { active: true })]);
    } catch (err) { toast(err.message); return; }
    const [offerings, types, rooms] = options;
    if (!offerings.length) { toast('Add an offering for this department and semester first.'); return; }
    const offering = select('offeringId', offerings.map((o) => [o.id, `${o.courseCode}${o.section ? ` (${o.section})` : ''} ${o.courseName}`]), String(s?.offeringId ?? offerings[0].id));
    const faculty = select('facultyId', [['', 'Everyone assigned']]);
    async function loadFaculty(selected = '') {
      const chosen = offering.value;
      const { data } = await api.get(`/course-offerings/${chosen}`);
      if (chosen !== offering.value) return;
      faculty.replaceChildren(h('option', { value: '' }, 'Everyone assigned'), ...data.assignments.filter((a) => !a.endDate).map((a) => h('option', { value: a.facultyId }, a.fullName)));
      faculty.value = selected;
    }
    offering.addEventListener('change', () => loadFaculty().catch((err) => toast(err.message)));
    try { await loadFaculty(String(s?.facultyId ?? '')); } catch (err) { toast(err.message); return; }
    const published = t.status === 'PUBLISHED';
    const dateName = s ? 'changeFrom' : 'effectiveFrom';
    formDialog(s ? 'Edit class' : 'Add class', {
      async onSubmit(data) {
        const body = Object.fromEntries([...data].map(([k, v]) => [k, v === '' ? null : v]));
        if (!body[dateName]) delete body[dateName];
        await (s ? api.patch(`${path}/slots/${s.id}`, body) : api.post(`${path}/slots`, body));
        toast('Saved.');
        reload();
      },
    }, field('Course', offering), field('Day', select('weekday', WEEKDAYS.filter(([d]) => t.workingWeekdays.includes(d)), String(s?.weekday ?? t.workingWeekdays[0]))),
    field('Starts', input('startTime', { type: 'time', value: s?.startTime })), field('Ends', input('endTime', { type: 'time', value: s?.endTime })),
    field('Type', select('classTypeId', types.map((x) => [x.id, x.name]), String(s?.classTypeId ?? types.find((x) => x.code === 'THEORY')?.id ?? types[0]?.id ?? ''))),
    field('Room', select('classroomId', [['', 'None'], ...rooms.map((r) => [r.id, r.code])], String(s?.classroomId ?? ''))), field('Faculty', faculty),
    published && field(s ? 'Change from' : 'Runs from', input(dateName, { type: 'date' }),
      { hint: s ? 'Earlier classes keep the old time. Today if left empty.' : 'The start of the semester if left empty.' }));
  }

  reload();
  return [h('p', {}, h('a', { href: '#/timetables' }, '← Back')), region];
}
