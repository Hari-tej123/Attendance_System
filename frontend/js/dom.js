import { api } from './api.js';

/** Builds an element. Text is always set as text, never parsed as HTML. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export function toast(message) {
  const node = h('div', { class: 'toast' }, message);
  document.getElementById('toasts').append(node);
  setTimeout(() => node.remove(), 5000);
}

const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
export const formatDateTime = (iso) => (iso ? dateTime.format(new Date(iso)) : 'Never');

const dateOnly = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
/** A class date (YYYY-MM-DD), which has no time zone. */
export const formatDate = (date) => (date ? dateOnly.format(new Date(`${date}T00:00:00Z`)) : '');

export const textarea = (name, props = {}) => h('textarea', { name, rows: 3, ...props });

export const badge = (text, kind = '') => h('span', { class: `badge ${kind}` }, text);

let nextId = 0;
/** A labelled input with room for its own error message. */
export function field(label, control, { hint } = {}) {
  const id = `f${++nextId}`;
  control.id = id;
  const describedBy = [hint && `${id}-hint`, `${id}-error`].filter(Boolean).join(' ');
  control.setAttribute('aria-describedby', describedBy);
  return h('div', { class: 'field' },
    h('label', { for: id }, label), control,
    hint && h('div', { class: 'hint', id: `${id}-hint` }, hint),
    h('div', { class: 'error-text', id: `${id}-error`, 'data-error-for': control.name }));
}

export const input = (name, props = {}) => h('input', { name, type: 'text', autocomplete: 'off', ...props });

export function select(name, options, value = '') {
  const node = h('select', { name }, options.map(([v, text]) => h('option', { value: v }, text)));
  node.value = value;
  return node;
}

export function checkboxes(legend, name, options, checked = []) {
  return h('fieldset', {}, h('legend', {}, legend),
    options.map(([value, text]) => {
      const box = h('input', { type: 'checkbox', name, value });
      box.checked = checked.includes(value);
      return h('label', { class: 'check' }, box, h('span', {}, text));
    }),
    h('div', { class: 'error-text', 'data-error-for': name }));
}

/** A form that shows progress, field errors and a general error. onSubmit receives FormData. */
export function form({ submit, onSubmit, extra = [], block = false }, ...fields) {
  const alert = h('div', { class: 'alert', role: 'alert', hidden: true });
  const button = h('button', { class: `btn primary ${block ? 'block' : ''}`, type: 'submit' }, submit);
  const node = h('form', { novalidate: true }, alert, fields,
    block ? button : h('div', { class: 'actions' }, extra, button));
  node.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    alert.hidden = true;
    node.querySelectorAll('[data-error-for]').forEach((e) => { e.textContent = ''; });
    node.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
    button.disabled = true;
    button.textContent = 'Please wait…';
    try {
      await onSubmit(new FormData(node));
    } catch (err) {
      showErrors(node, alert, err);
    } finally {
      button.disabled = false;
      button.textContent = submit;
    }
  });
  return node;
}

function showErrors(node, alert, err) {
  alert.textContent = err.message;
  alert.hidden = false;
  for (const { field: name, message } of Array.isArray(err.details) ? err.details : []) {
    const base = String(name).split('.')[0];
    const slot = node.querySelector(`[data-error-for="${base}"]`);
    if (!slot) continue;
    slot.textContent = message;
    node.querySelector(`[name="${base}"]`)?.setAttribute('aria-invalid', 'true');
  }
  node.querySelector('[aria-invalid]')?.focus();
}

export const button = (text, onClick, { kind = '', label } = {}) =>
  h('button', { class: `btn ${kind}`, type: 'button', 'aria-label': label, onClick }, text);

/** A button that saves a file from the server. */
export const downloadButton = (text, path, props) => button(text, async (event) => {
  const target = event.currentTarget;
  target.disabled = true;
  try { await api.download(typeof path === 'function' ? path() : path); } catch (err) { toast(err.message); }
  target.disabled = false;
}, props);

/** Opens a modal dialog. build(close) returns its contents. */
export function openDialog(title, build, { wide = false, onClose } = {}) {
  const heading = h('h2', { id: `d${++nextId}` }, title);
  const dialog = h('dialog', { 'aria-labelledby': heading.id, class: wide ? 'wide' : null });
  const close = () => dialog.close();
  dialog.append(heading, ...[build(close)].flat());
  dialog.addEventListener('close', () => { dialog.remove(); onClose?.(); });
  document.body.append(dialog);
  dialog.showModal();
}

/** A dialog holding one form, closed once onSubmit succeeds. */
export function formDialog(title, { submit = 'Save', intro, onSubmit }, ...fields) {
  openDialog(title, (close) => [intro && h('p', { class: 'muted' }, intro), form({
    submit,
    extra: [button('Cancel', close)],
    async onSubmit(data) {
      await onSubmit(data);
      close();
    },
  }, ...fields)].filter(Boolean));
}

/** Asks for a written reason, then runs the action with it. */
export function reasonDialog(title, message, { submit, label = 'Reason', name = 'reason', onSubmit }) {
  formDialog(title, { submit, intro: message, onSubmit: (data) => onSubmit(data.get(name)) },
    field(label, input(name, { maxlength: 500 })));
}

/** Runs an action. If an administrator may override the refusal, asks for the reason and retries. */
export async function withException(action) {
  try {
    await action({});
  } catch (err) {
    if (!err.details?.overridable) throw err;
    reasonDialog('Make an exception?', `${err.message} You can go ahead with a reason, which is kept in the audit log.`, {
      submit: 'Go ahead', name: 'exceptionReason', onSubmit: (exceptionReason) => action({ exceptionReason }),
    });
  }
}

export function confirmDialog(title, message, { confirm, danger = false, onConfirm }) {
  openDialog(title, (close) => {
    const alert = h('div', { class: 'alert', role: 'alert', hidden: true });
    const go = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, type: 'button' }, confirm);
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        await onConfirm();
        close();
      } catch (err) {
        alert.textContent = err.message;
        alert.hidden = false;
        go.disabled = false;
      }
    });
    return [alert, h('p', {}, message),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onClick: close }, 'Cancel'), go)];
  });
}

/**
 * An area filled by a request, with loading, error and retry states. If a newer load starts
 * first, the older answer is ignored.
 */
export function asyncRegion(load, render) {
  const region = h('div', { 'aria-live': 'polite' });
  let latest = 0;
  async function reload() {
    const mine = ++latest;
    region.setAttribute('aria-busy', 'true');
    if (!region.hasChildNodes()) region.replaceChildren(h('p', { class: 'state' }, 'Loading…'));
    let content;
    try {
      content = render(await load());
    } catch (err) {
      content = h('div', { class: 'state', role: 'alert' }, h('p', {}, err.message),
        h('button', { class: 'btn', type: 'button', onClick: reload }, 'Try again'));
    }
    if (mine !== latest) return;
    region.replaceChildren(...[content].flat());
    region.removeAttribute('aria-busy');
  }
  return { region, reload };
}

/** columns: [{ label, cell(row), nowrap }] */
export function table(caption, columns, rows, emptyText) {
  if (!rows.length) return h('p', { class: 'state' }, emptyText);
  return h('table', { 'aria-label': caption },
    h('thead', {}, h('tr', {}, columns.map((c) => h('th', { scope: 'col' }, c.label)))),
    h('tbody', {}, rows.map((row) => h('tr', {}, columns.map((c) =>
      h('td', { 'data-label': c.label, class: c.nowrap ? 'nowrap' : null }, h('div', {}, c.cell(row))))))));
}

export function pager(meta, onPage) {
  if (meta.totalPages <= 1) return null;
  const button = (text, page, disabled) =>
    h('button', { class: 'btn', type: 'button', disabled, onClick: () => onPage(page) }, text);
  return h('nav', { class: 'pager', 'aria-label': 'Pages' },
    button('Previous', meta.page - 1, meta.page <= 1),
    h('span', { class: 'small' }, `Page ${meta.page} of ${meta.totalPages} (${meta.total})`),
    button('Next', meta.page + 1, meta.page >= meta.totalPages));
}

export const pageHead = (title, ...actions) =>
  h('div', { class: 'page-head' }, h('h1', {}, title), h('div', { class: 'actions' }, actions));
