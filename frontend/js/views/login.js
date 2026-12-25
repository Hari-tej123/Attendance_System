import { api } from '../api.js';
import { field, form, h, input } from '../dom.js';

export function loginView({ message, onLogin }) {
  return h('main', { class: 'auth', id: 'main', tabindex: '-1' }, h('div', { class: 'card' },
    h('h1', {}, 'CampusAttend'),
    h('p', { class: 'muted', role: 'status' }, message ?? 'Log in with your institute account.'),
    form({
      submit: 'Log in',
      block: true,
      onSubmit: async (data) => onLogin((await api.post('/auth/login', Object.fromEntries(data))).data),
    },
    field('Institute email', input('email', { type: 'email', autocomplete: 'username', autocapitalize: 'none' })),
    field('Password', input('password', { type: 'password', autocomplete: 'current-password' }))),
    h('p', {}),
    h('p', { class: 'hint' }, 'Forgotten your password? Ask the academic office to reset it.')));
}
