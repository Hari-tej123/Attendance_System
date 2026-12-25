import { api, query } from '../api.js';
import { asyncRegion, badge, checkboxes, confirmDialog, field, form, formatDateTime, h, input, openDialog, pageHead, pager, select, table, toast } from '../dom.js';

const ROLES = [['STUDENT', 'Student'], ['FACULTY', 'Faculty'], ['HOD', 'Head of Department'], ['ADMIN', 'Administrator']];

export function usersView({ user: me }) {
  const filters = { q: '', role: '', status: '', page: 1 };
  const goTo = (page) => { filters.page = page; reload(); };
  const { region, reload } = asyncRegion(
    () => api.get(`/users${query(filters)}`),
    ({ data, meta }) => [table('Users', columns, data, 'No users match.'), pager(meta, goTo) ?? ''],
  );

  const columns = [
    { label: 'Name', cell: (u) => [u.fullName, h('div', { class: 'muted small' }, u.email)] },
    { label: 'Roles', cell: (u) => u.roles.map((r) => badge(r)) },
    { label: 'Status', cell: (u) => [
      u.status === 'ACTIVE' ? badge('Active', 'good') : badge('Inactive', 'bad'),
      u.mustChangePassword && h('div', { class: 'muted small' }, 'Temporary password')] },
    { label: 'Last login', cell: (u) => formatDateTime(u.lastLoginAt) },
    { label: 'Actions', cell: (u) =>
      h('button', { class: 'btn', type: 'button', 'aria-label': `Manage ${u.fullName}`, onClick: () => manage(u) }, 'Manage') },
  ];

  const cancel = (close) => [h('button', { class: 'btn', type: 'button', onClick: close }, 'Cancel')];

  function showPassword(name, password) {
    openDialog('Temporary password', (close) => [
      h('p', {}, `Give this password to ${name}. It is shown only once and must be changed at the next login.`),
      h('p', { class: 'secret' }, password),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onClick: close }, 'Done'))]);
  }

  function add() {
    openDialog('Add administrator', (close) => [
      h('p', { class: 'muted' }, 'Students and faculty get their login when you add them on the Students and Faculty pages.'),
      form({
      submit: 'Create', extra: cancel(close),
      async onSubmit(data) {
        const { data: created } = await api.post('/users', {
          fullName: data.get('fullName'), email: data.get('email'),
        });
        close();
        reload();
        showPassword(created.user.fullName, created.temporaryPassword);
      },
    },
    field('Full name', input('fullName', { maxlength: 200 })),
    field('Institute email', input('email', { type: 'email', maxlength: 254 })))]);
  }

  function manage(u) {
    const own = u.id === me.id;
    const active = u.status === 'ACTIVE';
    openDialog(u.fullName, (close) => {
      const go = (fn) => () => { close(); fn(); };
      return [
        form({
          submit: 'Save', extra: cancel(close),
          async onSubmit(data) {
            const profile = { fullName: data.get('fullName'), email: data.get('email') };
            const roles = data.getAll('roles');
            // Roles go first: they are the change most likely to be refused.
            if (roles.join() !== u.roles.join()) await api.put(`/users/${u.id}/roles`, { roles });
            if (profile.fullName !== u.fullName || profile.email !== u.email) await api.patch(`/users/${u.id}`, profile);
            close();
            toast('User saved.');
            reload();
          },
        },
        field('Full name', input('fullName', { value: u.fullName, maxlength: 200 })),
        field('Institute email', input('email', { type: 'email', value: u.email, maxlength: 254 })),
        checkboxes('Roles', 'roles', ROLES, u.roles)),
        !own && h('div', { class: 'actions' },
          h('button', { class: 'btn', type: 'button', onClick: go(() => reset(u)) }, 'Reset password'),
          h('button', { class: `btn ${active ? 'danger' : ''}`, type: 'button', onClick: go(() => setStatus(u)) }, active ? 'Deactivate' : 'Activate')),
      ].filter(Boolean);
    });
  }

  function reset(u) {
    confirmDialog('Reset password?', `${u.fullName} will be logged out everywhere and need a new temporary password.`, {
      confirm: 'Reset password',
      async onConfirm() {
        const { data } = await api.post(`/users/${u.id}/reset-password`);
        reload();
        showPassword(u.fullName, data.temporaryPassword);
      },
    });
  }

  function setStatus(u) {
    const active = u.status === 'ACTIVE';
    confirmDialog(active ? 'Deactivate account?' : 'Activate account?',
      active ? `${u.fullName} will be logged out at once and cannot log in. Their records are kept.` : `${u.fullName} will be able to log in again.`, {
        confirm: active ? 'Deactivate' : 'Activate', danger: active,
        async onConfirm() {
          await api.patch(`/users/${u.id}/status`, { status: active ? 'INACTIVE' : 'ACTIVE' });
          toast(`${u.fullName} is now ${active ? 'inactive' : 'active'}.`);
          reload();
        },
      });
  }

  const search = input('q', { type: 'search', placeholder: 'Name or email' });
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { filters.q = search.value.trim(); goTo(1); }, 300);
  });
  const filterSelect = (name, options) => {
    const node = select(name, options);
    node.addEventListener('change', () => { filters[name] = node.value; goTo(1); });
    return node;
  };

  reload();
  return [
    pageHead('Users', h('button', { class: 'btn primary', type: 'button', onClick: add }, 'Add administrator')),
    h('section', { class: 'card' },
      h('div', { class: 'filters' },
        field('Search', search),
        field('Role', filterSelect('role', [['', 'All roles'], ...ROLES])),
        field('Status', filterSelect('status', [['', 'All'], ['ACTIVE', 'Active'], ['INACTIVE', 'Inactive']]))),
      region),
  ];
}
