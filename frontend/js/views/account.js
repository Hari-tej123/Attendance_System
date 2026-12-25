import { badge, h, pageHead } from '../dom.js';
import { passwordView } from './password.js';

export function accountView({ user, onUser }) {
  return [
    pageHead('My account'),
    h('section', { class: 'card' }, h('dl', {},
      h('dt', {}, 'Name'), h('dd', {}, user.fullName),
      h('dt', {}, 'Email'), h('dd', {}, user.email),
      h('dt', {}, 'Roles'), h('dd', {}, user.roles.map((r) => badge(r))))),
    h('section', { class: 'card' }, h('h2', {}, 'Change password'),
      h('p', { class: 'muted small' }, 'This logs you out on every other device.'),
      passwordView({ onChanged: onUser })),
  ];
}
