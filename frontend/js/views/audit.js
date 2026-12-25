import { api, query } from '../api.js';
import { asyncRegion, field, formatDateTime, h, input, openDialog, pageHead, pager, select, table } from '../dom.js';

const readable = (code) => {
  const text = code.replaceAll('_', ' ').toLowerCase();
  return text[0].toUpperCase() + text.slice(1);
};

export function auditView() {
  const filters = { action: '', from: '', to: '', page: 1 };
  const goTo = (page) => { filters.page = page; reload(); };
  const { region, reload } = asyncRegion(
    () => api.get(`/audit-logs${query(filters)}`),
    ({ data, meta }) => [table('Audit log', columns, data, 'No activity matches.'), pager(meta, goTo) ?? ''],
  );

  const columns = [
    { label: 'Time', cell: (a) => formatDateTime(a.createdAt) },
    { label: 'User', cell: (a) => a.actorName ?? 'System' },
    { label: 'Action', cell: (a) => readable(a.action) },
    { label: 'Record', cell: (a) => `${a.entityType}${a.entityId ? ` ${a.entityId}` : ''}` },
    { label: 'Details', cell: (a) =>
      h('button', { class: 'btn', type: 'button', 'aria-label': `Details of ${readable(a.action)}`, onClick: () => details(a) }, 'View') },
  ];

  function details(a) {
    const value = (v) => (v ? h('pre', {}, JSON.stringify(v, null, 2)) : 'None');
    const rows = [['Time', formatDateTime(a.createdAt)], ['User', a.actorEmail ?? 'System'],
      ['Old value', value(a.oldValue)], ['New value', value(a.newValue)], ['Reason', a.reason ?? 'None'],
      ['IP address', a.ipAddress ?? 'None'], ['Request', a.requestId ?? 'None']];
    openDialog(readable(a.action), (close) => [
      h('dl', {}, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]).flat()),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onClick: close }, 'Close'))]);
  }

  const watch = (name, node) => {
    node.addEventListener('change', () => { filters[name] = node.value; goTo(1); });
    return node;
  };
  const actionSelect = watch('action', select('action', [['', 'All actions']]));
  // The list still works without this menu, so a failure here is not shown.
  api.get('/audit-logs/actions')
    .then(({ data }) => actionSelect.append(...data.map((a) => h('option', { value: a }, readable(a)))))
    .catch(() => {});

  reload();
  return [
    pageHead('Audit log'),
    h('section', { class: 'card' },
      h('div', { class: 'filters' },
        field('Action', actionSelect),
        field('From', watch('from', input('from', { type: 'date' }))),
        field('To', watch('to', input('to', { type: 'date' })))),
      region),
  ];
}
