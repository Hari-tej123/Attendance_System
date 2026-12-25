import { formatDate, h, table } from './dom.js';

const month = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const at = (date) => new Date(`${date}T00:00:00Z`);

const PERIODS = {
  weekly: { tab: 'Week', word: 'week', axis: (p) => day.format(at(p.startDate)), name: (p) => `Week of ${formatDate(p.startDate)}` },
  monthly: { tab: 'Month', word: 'month', axis: (p) => month.format(at(p.startDate)), name: (p) => month.format(at(p.startDate)) },
};

/** "Up 2.4 points", computed from the counts so it is not a difference of two cut numbers. */
function comparison(points, word) {
  const [before, now] = points.filter((p) => p.total > 0).slice(-2);
  if (!now) return null;
  const change = Math.round(1000 * (now.attended / now.total - before.attended / before.total)) / 10;
  if (change === 0) return `The latest ${word} is the same as the ${word} before.`;
  return `The latest ${word} is ${Math.abs(change)} points ${change > 0 ? 'higher' : 'lower'} than the ${word} before.`;
}

/** Attendance by week or month, as columns from 0 to 100%, with the same numbers in a table. */
export function trendCard({ weekly, monthly }) {
  if (!weekly.length) return h('section', { class: 'card' }, h('h2', {}, 'Attendance over time'), h('p', { class: 'state' }, 'No classes yet.'));
  const body = h('div', {});
  const tabs = Object.entries(PERIODS).map(([key, { tab }]) =>
    h('button', { type: 'button', class: 'btn', 'aria-label': `By ${tab.toLowerCase()}`, onClick: () => show(key) }, tab));

  function show(key) {
    const points = { weekly, monthly }[key];
    const { word, axis, name } = PERIODS[key];
    tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(Object.keys(PERIODS)[i] === key)));
    const tip = h('div', { class: 'tip', hidden: true });
    const value = (p) => (p.percentage === null ? 'Nothing counted' : `${p.percentage}%`);
    // Labels thin out so that they never touch, counted back from the latest period.
    const every = Math.ceil(points.length / 6);
    const columns = points.map((p, i) => {
      const details = `${name(p)}, ${p.classes} ${p.classes === 1 ? 'class' : 'classes'}`;
      const column = h('div', { class: 'column' });
      column.style.height = `${p.percentage ?? 0}%`;
      const slot = h('div', { class: 'slotx', tabindex: '0', role: 'img', 'aria-label': `${details}: ${value(p)}` }, column,
        (points.length - 1 - i) % every === 0 && h('span', { class: 'tick' }, axis(p)));
      const open = () => {
        tip.replaceChildren(h('strong', {}, value(p)), h('div', {}, details));
        tip.hidden = false;
        const room = plot.clientWidth - tip.offsetWidth;
        tip.style.left = `${Math.max(0, Math.min(room, slot.offsetLeft + slot.offsetWidth / 2 - tip.offsetWidth / 2))}px`;
      };
      const close = () => { tip.hidden = true; };
      for (const e of ['pointerenter', 'focus']) slot.addEventListener(e, open);
      for (const e of ['pointerleave', 'blur']) slot.addEventListener(e, close);
      return slot;
    });
    const plot = h('div', { class: 'plot' }, tip, columns);
    const text = comparison(points, word);
    body.replaceChildren(text ? h('p', {}, text) : '',
      h('div', { class: 'chart' }, h('div', { class: 'yaxis', 'aria-hidden': 'true' }, ['100%', '50%', '0%'].map((t) => h('span', {}, t))), plot),
      h('details', {}, h('summary', {}, 'Show as a table'), table(`Attendance by ${word}`, [
        { label: PERIODS[key].tab, cell: name }, { label: 'Classes', cell: (p) => p.classes }, { label: 'Attendance', cell: value },
      ], [...points].reverse(), '')));
  }
  show('weekly');
  return h('section', { class: 'card' }, h('div', { class: 'page-head' }, h('h2', {}, 'Attendance over time'), h('div', { class: 'actions defaults' }, tabs)), body);
}
