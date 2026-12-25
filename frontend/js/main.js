import { api } from './api.js';
import { h, toast } from './dom.js';
import { accountView } from './views/account.js';
import { auditView } from './views/audit.js';
import { classesView, sessionsView } from './views/attendance.js';
import { coursesView } from './views/courses.js';
import { externalView } from './views/external.js';
import { facultyView } from './views/faculty.js';
import { departmentView, instituteView, statisticsView, unsubmittedView } from './views/monitor.js';
import { loginView } from './views/login.js';
import { bell, notificationsView } from './views/notifications.js';
import { offeringsView } from './views/offerings.js';
import { passwordView } from './views/password.js';
import { myCoursesView, registerView, teachingView } from './views/portal.js';
import { scanView } from './views/qr.js';
import { myReportView, reportsView } from './views/reports.js';
import { myRequestsView, requestsView } from './views/requests.js';
import { rolesView } from './views/roles.js';
import { setupView } from './views/setup.js';
import { homeView, myAttendanceView, studentView } from './views/student.js';
import { studentsView } from './views/students.js';
import { myTimetableView, timetablesView } from './views/timetables.js';
import { usersView } from './views/users.js';

const app = document.getElementById('app');
let user = null;

const isManager = () => user.roles.includes('ADMIN') || user.roles.includes('HOD');

// inNav hides pages that a role can open but reaches another way.
const hidden = () => false;
// The first page a user may open is their landing page.
const PAGES = [
  { path: '/institute', title: 'Overview', permission: 'institute.monitor', view: instituteView },
  { path: '/department', title: 'Department', permission: 'departments.monitor', view: departmentView },
  { path: '/home', title: 'Overview', permission: 'student.self', view: homeView },
  { path: '/my-courses', title: 'My courses', permission: 'student.self', view: myCoursesView },
  { path: '/my-attendance', title: 'My attendance', permission: 'student.self', view: myAttendanceView },
  { path: '/my-requests', title: 'Correction requests', permission: 'student.self', view: myRequestsView, inNav: hidden },
  { path: '/my-report', title: 'Attendance report', permission: 'student.self', view: myReportView, inNav: hidden },
  { path: '/scan', title: 'Check in', permission: 'student.self', view: scanView, inNav: hidden },
  { path: '/register', title: 'Register', permission: 'student.self', view: registerView },
  { path: '/my-timetable', title: 'Timetable', permission: 'student.self', view: myTimetableView('/students/me/timetable') },
  { path: '/classes', title: 'Take attendance', permission: 'faculty.self', view: classesView },
  { path: '/teaching', title: 'My courses', permission: 'faculty.self', view: teachingView },
  { path: '/teaching-timetable', title: 'My timetable', permission: 'faculty.self', view: myTimetableView('/faculty/me/timetable') },
  { path: '/offerings', title: 'Offerings', permission: 'offerings.view', view: offeringsView, inNav: isManager },
  { path: '/sessions', title: 'Class history', permission: 'attendance.view', view: sessionsView },
  { path: '/requests', title: 'Requests', permission: 'requests.review', view: requestsView },
  { path: '/reports', title: 'Reports', permission: 'reports.view', view: reportsView },
  { path: '/statistics', title: 'Course attendance', permission: 'attendance.view', view: statisticsView, inNav: hidden },
  { path: '/unsubmitted', title: 'Classes without attendance', permission: 'attendance.view', view: unsubmittedView, inNav: hidden },
  { path: '/student', title: 'Student attendance', permission: 'attendance.view', view: studentView, inNav: hidden },
  { path: '/students', title: 'Students', permission: 'students.view', view: studentsView },
  { path: '/faculty', title: 'Faculty', permission: 'faculty.view', view: facultyView },
  { path: '/courses', title: 'Courses', permission: 'courses.view', view: coursesView, inNav: isManager },
  { path: '/timetables', title: 'Timetables', permission: 'timetable.view', view: timetablesView },
  { path: '/external', title: 'External learning', permission: 'external.manage', view: externalView },
  { path: '/setup', title: 'Setup', permission: 'academics.manage', view: setupView },
  { path: '/users', title: 'Users', permission: 'users.manage', view: usersView },
  { path: '/roles', title: 'Roles', permission: 'roles.manage', view: rolesView },
  { path: '/audit', title: 'Audit log', permission: 'audit.view', view: auditView },
  { path: '/notifications', title: 'Notifications', view: notificationsView, inNav: hidden },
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
  const page = path === '/' ? allowed[0] : PAGES.find((p) => path === p.path || path.startsWith(`${p.path}/`));
  const param = page && path.startsWith(`${page.path}/`) ? path.slice(page.path.length + 1) : null;
  const main = h('main', { id: 'main', tabindex: '-1' });
  if (!page) main.append(h('p', { class: 'state' }, 'This page does not exist.'));
  else if (!can(page.permission)) main.append(h('p', { class: 'state' }, 'You do not have access to this page.'));
  else main.append(...page.view({ user, onUser: signedIn, param }));
  setTitle(page?.title ?? 'Not found');

  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' }, allowed.filter((p) => !p.inNav || p.inNav()).map((p) =>
    h('a', { href: `#${p.path}`, 'aria-current': p === page ? 'page' : null }, p.title)));
  app.replaceChildren(
    h('header', { class: 'topbar' },
      h('a', { class: 'brand', href: '#/' }, 'CampusAttend'),
      h('div', { class: 'who small' }, h('div', {}, user.fullName), h('div', { class: 'muted-role' }, user.roles.join(', '))),
      bell(),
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
