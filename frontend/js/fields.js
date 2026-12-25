import { checkboxes, field, h, input, select } from './dom.js';

// Describes form fields once, for both "add" and "edit".
//   { name, label, type, options, hint, optional, createOnly, editOnly }
// type: text (default), number, date, datetime, email, time, select, checkbox, weekdays.
// options: a list of [value, text] or a function returning one, possibly after loading.

export const WEEKDAYS = [[1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday'], [7, 'Sunday']];

// Registration times are shown and typed as time in India.
const toLocal = (iso) => (iso ? new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 16) : '');
const fromLocal = (value) => `${value}:00+05:30`;

const shown = (defs, record) => defs.filter((d) => (record ? !d.createOnly : !d.editOnly));

function control(def, value, options) {
  const { name, label, type = 'text', hint } = def;
  if (type === 'weekdays') {
    return checkboxes(label, name, WEEKDAYS.map(([v, t]) => [String(v), t]), (value ?? [1, 2, 3, 4, 5]).map(String));
  }
  if (type === 'checkbox') {
    const box = h('input', { type: 'checkbox', name });
    box.checked = value ?? def.initial ?? false;
    return h('div', { class: 'field' }, h('label', { class: 'check' }, box, h('span', {}, label)), hint && h('div', { class: 'hint' }, hint));
  }
  const text = def.optional ? `${label} (optional)` : label;
  if (type === 'select') {
    const empty = [['', def.optional ? (def.emptyText ?? 'None') : 'Choose…']];
    const current = value ?? def.initial ?? '';
    const known = options.some(([v]) => String(v) === String(current));
    // A record can point to something that is now inactive and no longer in the list.
    const extra = current !== '' && !known ? [[current, 'Current choice']] : [];
    return field(text, select(name, [...empty, ...extra, ...options], String(current)), { hint });
  }
  const node = input(name, {
    type: type === 'datetime' ? 'datetime-local' : type,
    value: type === 'datetime' ? toLocal(value) : value ?? def.initial ?? null,
    inputmode: type === 'number' ? 'decimal' : null, step: type === 'number' ? 'any' : null,
  });
  return field(text, node, { hint });
}

export async function buildFields(defs, record) {
  const list = shown(defs, record);
  const options = await Promise.all(list.map((d) => (typeof d.options === 'function' ? d.options() : d.options)));
  return list.map((def, i) => control(def, record?.[def.name], options[i]));
}

/** Turns submitted form data into a request body. An emptied optional field is sent as null. */
export function readFields(defs, data, record) {
  const body = {};
  for (const { name, type = 'text', optional } of shown(defs, record)) {
    if (type === 'weekdays') body[name] = data.getAll(name).map(Number);
    else if (type === 'checkbox') body[name] = data.has(name);
    else {
      const value = data.get(name).trim();
      if (value === '') {
        if (!optional) body[name] = type === 'number' ? undefined : value;
        else if (record) body[name] = null;
      } else body[name] = type === 'datetime' ? fromLocal(value) : value;
    }
  }
  return body;
}
