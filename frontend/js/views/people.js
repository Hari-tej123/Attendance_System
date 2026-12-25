import { button, h, openDialog } from '../dom.js';

/** Shown once, after an account is created or its password reset. */
export function showPassword(name, password) {
  openDialog('Temporary password', (close) => [
    h('p', {}, `Give this password to ${name}. It is shown only once and must be changed at the next login.`),
    h('p', { class: 'secret' }, password),
    h('div', { class: 'actions' }, button('Done', close, { kind: 'primary' }))]);
}
