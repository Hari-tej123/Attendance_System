import { api, query } from '../api.js';
import { asyncRegion, badge, confirmDialog, field, form, h, input, openDialog, pageHead, pager, table, toast } from '../dom.js';

export function departmentsView({ user }) {
  const canManage = user.permissions.includes('departments.manage');
  let page = 1;
  const goTo = (p) => { page = p; reload(); };

  const { region, reload } = asyncRegion(
    () => api.get(`/departments${query({ page })}`),
    ({ data, meta }) => [table('Departments', columns, data, 'No departments yet.'), pager(meta, goTo) ?? ''],
  );

  const columns = [
    { label: 'Code', cell: (d) => d.code },
    { label: 'Name', cell: (d) => d.name },
    { label: 'Status', cell: (d) => (d.isActive ? badge('Active', 'good') : badge('Inactive', 'bad')) },
    canManage && { label: 'Actions', cell: actions },
  ].filter(Boolean);

  function actions(d) {
    return h('div', { class: 'actions' },
      h('button', { class: 'btn', type: 'button', 'aria-label': `Edit ${d.name}`, onClick: () => edit(d) }, 'Edit'),
      h('button', {
        class: `btn ${d.isActive ? 'danger' : ''}`, type: 'button',
        'aria-label': `${d.isActive ? 'Deactivate' : 'Activate'} ${d.name}`, onClick: () => toggle(d),
      }, d.isActive ? 'Deactivate' : 'Activate'));
  }

  function toggle(d) {
    const verb = d.isActive ? 'Deactivate' : 'Activate';
    confirmDialog(`${verb} department?`, `${d.name} (${d.code})`, {
      confirm: verb, danger: d.isActive,
      async onConfirm() {
        await api.patch(`/departments/${d.id}`, { isActive: !d.isActive });
        toast(`${d.name} is now ${d.isActive ? 'inactive' : 'active'}.`);
        reload();
      },
    });
  }

  function edit(d) {
    openDialog(d ? 'Edit department' : 'Add department', (close) => form({
      submit: 'Save',
      extra: [h('button', { class: 'btn', type: 'button', onClick: close }, 'Cancel')],
      async onSubmit(data) {
        const body = Object.fromEntries(data);
        await (d ? api.patch(`/departments/${d.id}`, body) : api.post('/departments', body));
        close();
        toast('Department saved.');
        reload();
      },
    },
    field('Code', input('code', { value: d?.code, maxlength: 20 }), { hint: 'Short and unique, such as CSE.' }),
    field('Name', input('name', { value: d?.name, maxlength: 200 }))));
  }

  reload();
  return [
    pageHead('Departments', canManage && h('button', { class: 'btn primary', type: 'button', onClick: () => edit(null) }, 'Add department')),
    h('section', { class: 'card' }, region),
  ];
}
