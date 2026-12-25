import { api, loadAll } from '../api.js';
import { crudSection, editRecord, listCard } from '../crud.js';
import { badge, button, confirmDialog, field, formatDate, formDialog, h, input, pageHead, toast } from '../dom.js';
import { semesterOptions, termName } from '../options.js';

const STATUS = { ENROLLED: ['Enrolled', ''], COMPLETED: ['Completed', 'good'], DROPPED: ['Dropped', 'bad'] };
const externalOptions = async () => (await loadAll('/external-courses')).map((c) => [c.id, `${c.code} – ${c.title}`]);

export function externalView() {
  const courses = crudSection({
    noun: 'external course', path: '/external-courses', filterDefs: [{ name: 'q', label: 'Search', search: 'Code or title' }],
    fields: [{ name: 'provider', label: 'Provider', initial: 'NPTEL' }, { name: 'code', label: 'Code' }, { name: 'title', label: 'Title' },
      { name: 'durationWeeks', label: 'Weeks', type: 'number', optional: true }],
    columns: [{ label: 'Course', cell: (c) => [c.title, h('div', { class: 'muted small' }, `${c.provider} ${c.code}`)] }, { label: 'Weeks', cell: (c) => c.durationWeeks ?? '' }],
  });
  const enrolments = listCard({
    caption: 'External enrolments', path: '/external-enrolments', empty: 'No external enrolments match.',
    filterDefs: [{ name: 'q', label: 'Search', search: 'Student or course' }, { name: 'status', label: 'Status', options: Object.entries(STATUS).map(([k, [t]]) => [k, t]) }],
    columns: [
      { label: 'Student', cell: (e) => [e.studentName, h('div', { class: 'muted small' }, e.rollNumber)] },
      { label: 'Course', cell: (e) => [e.title, h('div', { class: 'muted small' }, `${e.provider} ${e.code}, ${termName(e)}`)] },
      { label: 'Status', cell: (e) => [badge(...STATUS[e.status]), e.completedOn && h('div', { class: 'muted small' },
        `${formatDate(e.completedOn)}${e.score === null ? '' : `, score ${e.score}`}`)] },
      { label: 'Actions', cell: (e) => (e.status !== 'ENROLLED' ? '' : h('div', { class: 'actions' },
        button('Complete', () => formDialog('Record completion', {
          intro: `${e.studentName}: ${e.title}`,
          async onSubmit(data) {
            await api.post(`/external-enrolments/${e.id}/complete`, Object.fromEntries([...data].filter(([k, v]) => v !== '' || k === 'completedOn')));
            enrolments.reload();
          },
        }, field('Completed on', input('completedOn', { type: 'date' })), field('Score (optional)', input('score', { type: 'number', step: 'any' })), field('Certificate number (optional)', input('certificateNo'))),
        { label: `Complete ${e.title} for ${e.studentName}` }),
        button('Drop', () => confirmDialog('Mark as dropped?', `${e.studentName}: ${e.title}`, {
          confirm: 'Drop', danger: true, async onConfirm() { await api.post(`/external-enrolments/${e.id}/drop`); toast('Marked as dropped.'); enrolments.reload(); },
        }), { kind: 'danger', label: `Drop ${e.title} for ${e.studentName}` }))) },
    ],
  });
  const enrol = () => editRecord({
    title: 'Record an enrolment', path: '/external-enrolments', onSaved: enrolments.reload,
    fields: [{ name: 'rollNumber', label: 'Roll number' }, { name: 'externalCourseId', label: 'Course', type: 'select', options: externalOptions },
      { name: 'semesterId', label: 'Semester', type: 'select', options: semesterOptions }],
  });
  return [
    pageHead('External learning', button('Record an enrolment', enrol, { kind: 'primary' })),
    h('p', { class: 'muted' }, 'Independent courses the institute does not run. They have no attendance here. For an NPTEL course run by the institute, add a course offering instead.'),
    enrolments.card,
    h('div', { class: 'page-head' }, h('h2', {}, 'External courses'), courses.add), courses.card,
  ];
}
