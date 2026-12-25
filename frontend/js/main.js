import { api } from './api.js';
import { h, toast } from './dom.js';
import { accountView } from './views/account.js';
import { auditView } from './views/audit.js';
import { departmentsView } from './views/departments.js';
import { loginView } from './views/login.js';
import { passwordView } from './views/password.js';
import { rolesView } from './views/roles.js';
import { usersView } from './views/users.js';

const app = document.getElementById('app');
let user = null;

const PAGES = [
  { path: '/departments', title: 'Departments', permission: 'departments.view', view: departmentsView },
  { path: '/users', title: 'Users', permission: 'users.manage', view: usersView },
  { path: '/roles', title: 'Roles', permission: 'roles.manage', view: rolesView },
  { path: '/audit', title: 'Audit log', permission: 'audit.view', view: auditView },
  { path: '/account', title: 'My account', view: accountView },
];

const can = (permission) => !permission || user.permissions.includes(permission);
const currentPath = () => location.hash.replace(/^#/, '') || '/';

function setTitle(title) {
  document.title = `${title} · CampusAttend`;
}

function showLogin(message) {
  user = null;
  setTitle('Log in');
  app.replaceChildren(loginView({ message, onLogin: signedIn }));
}

function showForcedPassword() {
  setTitle('Choose a new password');
  app.replaceChildren(h('main', { class: 'auth', id: 'main' }, h('div', { class: 'card' },
    h('h1', {}, 'Choose a new password'),
    h('p', { class: 'muted' }, 'Your current password is temporary. Set your own to continue.'),
    passwordView({ onChanged: signedIn }),
    h('p', {}), h('button', { class: 'btn block', type: 'button', onClick: logout }, 'Log out'))));
}

function signedIn(nextUser) {
  user = nextUser;
  render();
}

async function logout() {
  try {
    await api.post('/auth/logout');
    location.hash = '';
    showLogin('You have logged out.');
  } catch (err) {
    toast(err.message);
  }
}

function render() {
  if (!user) return showLogin();
  if (user.mustChangePassword) return showForcedPassword();
  const allowed = PAGES.filter((p) => can(p.permission));
  const path = currentPath();
  const page = path === '/' ? allowed[0] : PAGES.find((p) => p.path === path);
  const main = h('main', { id: 'main', tabindex: '-1' });
  if (!page) main.append(h('p', { class: 'state' }, 'This page does not exist.'));
  else if (!can(page.permission)) main.append(h('p', { class: 'state' }, 'You do not have access to this page.'));
  else main.append(...page.view({ user, onUser: signedIn }));
  setTitle(page?.title ?? 'Not found');

  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' }, allowed.map((p) =>
    h('a', { href: `#${p.path}`, 'aria-current': p === page ? 'page' : null }, p.title)));
  app.replaceChildren(
    h('header', { class: 'topbar' },
      h('a', { class: 'brand', href: '#/' }, 'CampusAttend'),
      h('div', { class: 'who small' }, h('div', {}, user.fullName), h('div', { class: 'muted-role' }, user.roles.join(', '))),
      h('button', { class: 'btn', type: 'button', onClick: logout }, 'Log out')),
    nav, main);
  nav.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

async function start() {
  try {
    user = (await api.get('/auth/me')).data;
    render();
  } catch (err) {
    if (err.status === 401) return showLogin();
    app.replaceChildren(h('div', { class: 'state', role: 'alert' }, h('p', {}, err.message),
      h('button', { class: 'btn', type: 'button', onClick: start }, 'Try again')));
  }
}

window.addEventListener('hashchange', () => {
  if (!user) return;
  render();
  document.getElementById('main')?.focus();
});
window.addEventListener('session-ended', () => {
  if (!user) return;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  showLogin('Your session has ended. Please log in again.');
});
window.addEventListener('password-change-required', () => {
  if (user && !user.mustChangePassword) signedIn({ ...user, mustChangePassword: true });
});
// The hash holds the page address, so the skip link moves focus itself.
document.getElementById('skip').addEventListener('click', (event) => {
  event.preventDefault();
  document.getElementById('main')?.focus();
});

start();
