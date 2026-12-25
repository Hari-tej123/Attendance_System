import { api, query } from './api.js';
import { button, field, form, h, input, openDialog, select, table, toast } from './dom.js';

const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** Saves text as a CSV file. Cells that a spreadsheet would run as a formula are made plain text. */
export function downloadCsv(name, rows) {
  const cell = (value) => {
    const text = String(value ?? '');
    return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
  };
  const url = URL.createObjectURL(new Blob([`\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showCredentials(credentials) {
  openDialog('Import finished', (close) => [
    h('p', {}, `${count(credentials.length, 'account')} created. Download their temporary passwords now: they cannot be shown again.`),
    h('div', { class: 'actions' }, button('Close', close), button('Download passwords', () => downloadCsv('temporary-passwords.csv',
      [['ID', 'Name', 'Email', 'Temporary password'], ...credentials.map((c) => [c.id, c.fullName, c.email, c.temporaryPassword])]), { kind: 'primary' }))]);
}

/** Checks the file first and shows every problem by row. Importing is only offered once it is clean. */
export async function importDialog({ title, path, columns, optional = [], semesters, onDone }) {
  openDialog(title, (close) => {
    const result = h('div', { 'aria-live': 'polite' });
    const file = input('file', { type: 'file', accept: '.csv,.xlsx' });
    const semester = semesters && select('semesterId', semesters, String(semesters[0]?.[0] ?? ''));
    const clear = () => result.replaceChildren();
    file.addEventListener('change', clear);
    semester?.addEventListener('change', clear);
    const url = (dryRun) => path + query({ dryRun, semesterId: semester?.value });

    async function save() {
      const { data } = await api.upload(url(false), file.files[0]);
      close();
      toast(`${count(data.totalRows, 'row')} imported.`);
      onDone();
      if (data.credentials.length) showCredentials(data.credentials);
    }

    return [
      h('p', {}, 'CSV or Excel (.xlsx), first row with these column names:'),
      h('pre', {}, columns.join(', '), optional.length ? `\nOptional: ${optional.join(', ')}` : ''),
      h('p', {}, button('Download template', () => downloadCsv('template.csv', [[...columns, ...optional]]))),
      form({
        submit: 'Check file', extra: [button('Cancel', close)],
        async onSubmit() {
          clear();
          if (!file.files[0]) throw new Error('Choose a file first.');
          const { data } = await api.upload(url(true), file.files[0]);
          if (data.errors.length) {
            result.replaceChildren(h('p', { class: 'alert' }, `${count(data.errors.length, 'problem')} found. Fix the file and check it again. Nothing was imported.`),
              table('Problems', [{ label: 'Row', cell: (e) => e.row }, { label: 'Column', cell: (e) => e.field ?? '' }, { label: 'Problem', cell: (e) => e.message }], data.errors, ''));
          } else {
            result.replaceChildren(form({ submit: `Import ${count(data.totalRows, 'row')}`, onSubmit: save }, h('p', {}, 'No problems found.')));
          }
        },
      }, semester && field('Semester', semester), field('File', file)),
      result,
    ];
  });
}
