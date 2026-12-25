import { api, query } from '../api.js';
import { asyncRegion, button, formatDateTime, h, pager, pageHead, toast } from '../dom.js';

const count = h('span', { class: 'count', hidden: true });
const link = h('a', { class: 'btn', href: '#/notifications' }, h('span', { 'aria-hidden': 'true' }, '🔔'), count);

function show(unread) {
  count.hidden = unread === 0;
  count.textContent = unread > 99 ? '99+' : unread;
  link.setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
}
// The number is a hint, so a failure is not worth an error message.
const refresh = () => api.get('/notifications/unread-count').then(({ data }) => show(data.unread)).catch(() => {});

let timer;
/** The link in the header with the number of unread notifications. */
export function bell() {
  show(0);
  refresh();
  clearInterval(timer);
  timer = setInterval(() => { if (link.isConnected && !document.hidden) refresh(); }, 60_000);
  return link;
}

export function notificationsView() {
  const state = { page: 1, pageSize: 20 };
  const read = async (path) => {
    try { show((await api.post(path)).data.unread); } catch (err) { toast(err.message); }
    reload();
  };
  const { region, reload } = asyncRegion(() => api.get(`/notifications${query(state)}`), ({ data, meta }) => [
    data.length ? h('ul', { class: 'notices' }, data.map((n) => h('li', { class: n.readAt ? '' : 'unread' },
      h('div', {}, h('p', {}, n.link ? h('a', { href: n.link, onClick: () => { if (!n.readAt) read(`/notifications/${n.id}/read`); } }, n.title) : h('strong', {}, n.title)),
        h('p', { class: 'small' }, n.body), h('p', { class: 'small muted' }, formatDateTime(n.createdAt))),
      !n.readAt && button('Mark read', () => read(`/notifications/${n.id}/read`), { label: `Mark "${n.title}" as read` }))))
      : h('p', { class: 'state' }, 'You have no notifications.'),
    pager(meta, (page) => { state.page = page; reload(); }) ?? '',
  ]);
  reload();
  return [pageHead('Notifications', button('Mark all as read', () => read('/notifications/read-all'))), h('section', { class: 'card' }, region)];
}
