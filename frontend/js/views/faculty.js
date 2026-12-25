import { api } from '../api.js';
import { editRecord, listCard } from '../crud.js';
import { asyncRegion, badge, button, confirmDialog, formatDate, h, pageHead, table, toast } from '../dom.js';
import { importDialog } from '../imports.js';
import { departmentOptions, facultyOptions } from '../options.js';
import { showPassword } from './people.js';

const FIELDS = [
  { name: 'facultyCode', label: 'Faculty ID' }, { name: 'fullName', label: 'Full name' },
  { name: 'email', label: 'Institute email', type: 'email' },
  { name: 'departmentId', label: 'Department', type: 'select', options: departmentOptions },
  { name: 'designation', label: 'Designation' },
  { name: 'linkExisting', label: 'This person already has a login, such as an administrator', type: 'checkbox', createOnly: true },
];

export function facultyView({ user }) {
  const canManage = user.permissions.includes('faculty.manage');
  const edit = (record) => editRecord({
    title: record ? 'Edit faculty member' : 'Add faculty member', path: '/faculty', fields: FIELDS, record,
    onSaved(data, isNew) {
      list.reload();
      if (isNew && data.temporaryPassword) showPassword(data.faculty.fullName, data.temporaryPassword);
    },
  });
  const list = listCard({
    caption: 'Faculty', path: '/faculty', empty: 'No faculty match.',
    filterDefs: [{ name: 'q', label: 'Search', search: 'ID, name or email' }, canManage && { name: 'departmentId', label: 'Department', options: departmentOptions }].filter(Boolean),
    columns: [
      { label: 'Name', cell: (f) => [f.fullName, h('div', { class: 'muted small' }, f.facultyCode)] },
      { label: 'Department', cell: (f) => f.departmentCode }, { label: 'Designation', cell: (f) => f.designation },
      { label: 'Status', cell: (f) => (f.isActive ? badge('Active', 'good') : badge('Inactive', 'bad')) },
      canManage && { label: 'Actions', cell: (f) => button('Edit', () => edit(f), { label: `Edit ${f.fullName}` }) },
    ],
  });
  if (!canManage) return [pageHead('Faculty'), list.card];

  const hods = asyncRegion(() => api.get('/hod-assignments'), ({ data }) => table('HOD assignments', [
    { label: 'Department', cell: (a) => a.departmentCode }, { label: 'HOD', cell: (a) => a.facultyName },
    { label: 'Dates', cell: (a) => `From ${formatDate(a.startDate)}${a.endDate ? `, ended ${formatDate(a.endDate)}` : ''}` },
    { label: 'Actions', cell: (a) => (a.endDate ? '' : button('End', () => confirmDialog('End this HOD assignment?', `${a.facultyName}, ${a.departmentName}`, {
      confirm: 'End', danger: true, async onConfirm() { await api.post(`/hod-assignments/${a.id}/end`); toast('Assignment ended.'); hods.reload(); },
    }), { kind: 'danger', label: `End HOD assignment of ${a.facultyName}` })) },
  ], data, 'No HODs assigned yet.'));
  hods.reload();
  const assign = () => editRecord({
    title: 'Assign HOD', path: '/hod-assignments', intro: 'This replaces the department’s current HOD from the start date.', onSaved: hods.reload,
    fields: [{ name: 'departmentId', label: 'Department', type: 'select', options: departmentOptions }, { name: 'facultyId', label: 'Faculty member', type: 'select', options: facultyOptions },
      { name: 'startDate', label: 'From', type: 'date', optional: true, hint: 'Today if left empty.' }],
  });

  return [
    pageHead('Faculty',
      button('Import', () => importDialog({
        title: 'Import faculty', path: '/faculty/import', columns: ['faculty_code', 'full_name', 'email', 'department_code', 'designation'], onDone: () => list.reload(),
      })),
      button('Add faculty member', () => edit(null), { kind: 'primary' })),
    list.card,
    h('section', { class: 'card' }, h('div', { class: 'page-head' }, h('h2', {}, 'Heads of department'), button('Assign HOD', assign)), hods.region),
  ];
}
