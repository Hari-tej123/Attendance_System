import { api } from '../api.js';
import { asyncRegion, button, formatDate, h, openDialog, pageHead } from '../dom.js';
import { courseCode } from '../statistics.js';

const RENEW_EARLY = 5; // seconds before a code expires
const POLL = 3000;

/**
 * Shows a code that renews itself until the dialog closes, which also stops it. onScans receives
 * everyone who has checked in.
 */
export function showCode(path, expected, onScans) {
  const image = h('img', { class: 'qr', alt: 'QR code for checking in to this class', hidden: true });
  const status = h('p', { class: 'state' }, 'Loading…');
  const count = h('p', { class: 'center', role: 'status' });
  let open = true;
  let renewAt = 0;
  let timer;

  async function tick() {
    try {
      if (Date.now() >= renewAt) {
        const { data } = await api.post(`${path}/qr`);
        if (!open) { await api.remove(`${path}/qr`); return; } // closed while the new code was made
        renewAt = Date.now() + (data.ttlSeconds - RENEW_EARLY) * 1000;
        image.src = data.image;
        image.hidden = false;
      }
      const { data: claims } = await api.get(`${path}/qr/claims`);
      count.textContent = `${claims.length} of ${expected} have scanned`;
      onScans(claims);
      status.hidden = true;
    } catch (err) {
      status.textContent = err.message;
      status.hidden = false;
      if (Date.now() >= renewAt) image.hidden = true; // never show a code that no longer works
      if (err.status >= 400 && err.status < 500) return; // the class is closed; trying again will not help
    }
    if (open) timer = setTimeout(tick, POLL);
  }

  openDialog('Scan to check in', (close) => [
    h('p', { class: 'center' }, 'Students scan this with their phone camera and log in.'), image, status, count,
    h('p', { class: 'muted small' }, 'A scan does not prove that someone is in the room. After closing, fill in the marks from the scans, check them and submit.'),
    h('div', { class: 'actions' }, button('Stop and close', close, { kind: 'primary' })),
  ], {
    wide: true,
    onClose() {
      open = false;
      clearTimeout(timer);
      api.get(`${path}/qr/claims`).then(({ data }) => onScans(data)).catch(() => {});
      api.remove(`${path}/qr`).catch(() => {}); // it expires by itself anyway
    },
  });
  tick();
}

/** Where the code leads. Checks in at once; scanning twice does no harm. */
export function scanView({ param }) {
  const message = (title, ...text) => h('section', { class: 'card center' }, h('h2', {}, title), text, h('p', {}, h('a', { href: '#/home' }, 'Go to my overview')));
  const { region, reload } = asyncRegion(async () => {
    try {
      return (await api.post('/attendance/qr-claims', { token: param ?? '' })).data;
    } catch (err) {
      if (err.code === 'ALREADY_CLAIMED') return null;
      throw err;
    }
  }, (c) => (c ? message('You have checked in', h('p', {}, `${courseCode(c)} ${c.courseName}, ${formatDate(c.classDate)}, ${c.startTime} – ${c.endTime}`),
    h('p', { class: 'muted' }, 'Your teacher confirms the attendance for the class.')) : message('You had already checked in', h('p', { class: 'muted' }, 'Nothing else to do.'))));
  reload();
  return [pageHead('Check in'), region];
}
