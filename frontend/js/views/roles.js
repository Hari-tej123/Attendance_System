import { api } from '../api.js';
import { asyncRegion, checkboxes, form, h, pageHead, toast } from '../dom.js';

export function rolesView() {
  const { region, reload } = asyncRegion(() => api.get('/roles'), ({ data }) => data.roles.map((role) =>
    h('section', { class: 'card' }, h('h2', {}, role.name), form({
      submit: 'Save',
      async onSubmit(formData) {
        await api.patch(`/roles/${role.id}/permissions`, { permissions: formData.getAll('permissions') });
        toast(`${role.name} permissions saved.`);
      },
    }, checkboxes(`What a ${role.name} can do`, 'permissions',
      data.permissions.map((p) => [p.code, p.description]), role.permissions)))));
  reload();
  return [
    pageHead('Roles'),
    h('p', { class: 'muted' }, 'Changes apply at once to everyone with the role. Access to individual records is still limited by department, course and ownership.'),
    region,
  ];
}
