import { api, query } from './api.js';
import { asyncRegion, button, field, formDialog, h, input, pager, select, table, toast } from './dom.js';
import { buildFields, readFields } from './fields.js';

/** Search box and menus above a list. Changing one goes back to page 1. */
export function filterBar(filters, definitions, onChange) {
  return h('div', { class: 'filters' }, definitions.map(({ name, label, options, search, type, all = 'All' }) => {
    let node;
    if (type === 'date') {
      node = input(name, { type, value: filters[name] || null });
      node.addEventListener('change', () => { filters[name] = node.value; onChange(); });
      return field(label, node);
    }
    if (search) {
      node = input(name, { type: 'search', placeholder: search, value: filters[name] });
      let timer;
      node.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => { filters[name] = node.value.trim(); onChange(); }, 300);
      });
    } else {
      node = select(name, [['', all], ...(Array.isArray(options) ? options : [])], filters[name] ?? '');
      if (typeof options === 'function') {
        // The list works without the menu, so a failure here only leaves it at "All".
        options().then((items) => {
          node.append(...items.map(([v, t]) => h('option', { value: v }, t)));
          node.value = filters[name] ?? '';
        }).catch(() => {});
      }
      node.addEventListener('change', () => { filters[name] = node.value; onChange(); });
    }
    return field(label, node);
  }));
}

/** A paged, filtered list. Returns its element and a reload function. */
export function listCard({ caption, path, columns, filters = {}, filterDefs = [], empty }) {
  const state = { page: 1, ...filters };
  const goTo = (page) => { state.page = page; reload(); };
  const { region, reload } = asyncRegion(() => api.get(path + query(state)),
    ({ data, meta }) => [table(caption, columns.filter(Boolean), data, empty), (meta && pager(meta, goTo)) ?? '']);
  reload();
  return {
    reload,
    state,
    card: h('section', { class: 'card' }, filterDefs.length > 0 && filterBar(state, filterDefs, () => goTo(1)), region),
  };
}

/** Opens an add or edit form for one record. */
export async function editRecord({ title, path, fields, record, intro, onSaved, toBody = (b) => b }) {
  let nodes;
  try {
    nodes = await buildFields(fields, record);
  } catch (err) {
    toast(err.message);
    return;
  }
  formDialog(title, {
    intro,
    async onSubmit(data) {
      const body = toBody(readFields(fields, data, record), record);
      const res = await (record ? api.patch(`${path}/${record.id}`, body) : api.post(path, body));
      toast('Saved.');
      onSaved(res.data, !record);
    },
  }, ...nodes);
}

/** A complete list, add and edit screen for a simple record. */
export function crudSection({ noun, path, fields, columns, filterDefs, canManage = true, empty, rowActions = () => [], fromRecord = (r) => r, toBody }) {
  const open = (record) => editRecord({
    title: `${record ? 'Edit' : 'Add'} ${noun}`, path, fields, toBody, record: record && fromRecord(record), onSaved: () => list.reload(),
  });
  const list = listCard({
    caption: noun, path, filterDefs, empty: empty ?? 'Nothing here yet.',
    columns: [...columns, canManage && {
      label: 'Actions',
      cell: (r) => h('div', { class: 'actions' }, button('Edit', () => open(r), { label: `Edit ${r.name ?? r.code ?? r.title ?? noun}` }), rowActions(r, list.reload)),
    }],
  });
  return { add: canManage && button(`Add ${noun}`, () => open(null), { kind: 'primary' }), card: list.card, reload: list.reload };
}
