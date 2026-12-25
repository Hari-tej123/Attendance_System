import { api } from '../api.js';
import { editRecord, listCard } from '../crud.js';
import { badge, button, field, formDialog, h, input, pageHead, select, toast } from '../dom.js';
import { importDialog } from '../imports.js';
import { batchOptions, departmentOptions } from '../options.js';
import { showPassword } from './people.js';

const FIELDS = [
  { name: 'rollNumber', label: 'Roll number' }, { name: 'fullName', label: 'Full name' },
  { name: 'email', label: 'Institute email', type: 'email' },
  { name: 'batchId', label: 'Batch', type: 'select', options: batchOptions, hint: 'Sets the programme and department.' },
  { name: 'currentSemesterNo', label: 'Current semester', type: 'number', hint: 'From 1 to 10.' },
  { name: 'section', label: 'Section', optional: true },
];

export function studentsView({ user }) {
  const canManage = user.permissions.includes('students.manage');
  const edit = (record) => editRecord({
    title: record ? 'Edit student' : 'Add student', path: '/students', fields: FIELDS, record,
    onSaved(data, isNew) {
      list.reload();
      if (isNew) showPassword(data.student.fullName, data.temporaryPassword);
    },
  });

  async function promote() {
    const batches = await batchOptions().catch((err) => { toast(err.message); });
    if (!batches) return;
    formDialog('Move a batch up', {
      submit: 'Move up', intro: 'Moves every active student of the batch who is now in this semester to the next one.',
      async onSubmit(data) {
        const { data: result } = await api.post('/students/promote', { batchId: data.get('batchId'), fromSemesterNo: data.get('fromSemesterNo') });
        toast(result.moved ? `${result.moved} students moved up.` : 'No students are in that semester.');
        list.reload();
      },
    }, field('Batch', select('batchId', batches, String(batches[0]?.[0] ?? ''))), field('Semester they are in now', input('fromSemesterNo', { type: 'number' })));
  }

  const list = listCard({
    caption: 'Students', path: '/students', empty: 'No students match.',
    filterDefs: [{ name: 'q', label: 'Search', search: 'Roll number, name or email' },
      canManage && { name: 'departmentId', label: 'Department', options: departmentOptions },
      { name: 'batchId', label: 'Batch', options: batchOptions },
      { name: 'semesterNo', label: 'Semester', options: Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)]) }].filter(Boolean),
    columns: [
      { label: 'Student', cell: (s) => [h('a', { href: `#/student/${s.id}` }, s.fullName), h('div', { class: 'muted small' }, s.rollNumber)] },
      { label: 'Batch', cell: (s) => [s.batchName, h('div', { class: 'muted small' }, `${s.departmentCode} ${s.programmeCode}`)] },
      { label: 'Semester', cell: (s) => `${s.currentSemesterNo}${s.section ? `, section ${s.section}` : ''}` },
      { label: 'Status', cell: (s) => (s.status === 'ACTIVE' ? badge('Active', 'good') : badge('Inactive', 'bad')) },
      canManage && { label: 'Actions', cell: (s) => button('Edit', () => edit(s), { label: `Edit ${s.fullName}` }) },
    ],
  });

  return [
    pageHead('Students', canManage && [
      button('Move batch up', promote),
      button('Import', () => importDialog({
        title: 'Import students', path: '/students/import', optional: ['section'],
        columns: ['roll_number', 'full_name', 'email', 'department_code', 'programme_code', 'admission_year', 'semester_no'], onDone: () => list.reload(),
      })),
      button('Add student', () => edit(null), { kind: 'primary' })]),
    canManage && h('p', { class: 'muted small' }, 'To deactivate an account or reset a password, use the Users page.'),
    list.card,
  ].filter(Boolean);
}
