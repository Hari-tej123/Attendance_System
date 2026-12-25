const { addDays } = require('../utils/dates');

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Whether classes run on a date, and which weekday's timetable applies. An extra working day wins
 * over a holiday. `events` are the semester's calendar entries.
 */
function dayRules(semester, date, events) {
  const event = (type) => events.find((e) => e.eventType === type && e.startDate <= date && date <= e.endDate);
  const actual = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
  const extra = event('WORKING_DAY');
  if (extra) return { isClassDay: true, weekday: extra.followsWeekday ?? actual, notice: extra.title };
  const off = event('HOLIDAY') ?? event('EXAM_PERIOD');
  if (off) return { isClassDay: false, weekday: actual, notice: off.title };
  if (!semester.workingWeekdays.includes(actual)) return { isClassDay: false, weekday: actual, notice: `${DAYS[actual]} is not a working day` };
  return { isClassDay: true, weekday: actual, notice: null };
}

/** Every class day of the semester up to a date: [{ date, weekday }]. */
function classDaysUntil(semester, until, events) {
  const days = [];
  for (let date = semester.startDate; date <= semester.endDate && date <= until; date = addDays(date, 1)) {
    const { isClassDay, weekday } = dayRules(semester, date, events);
    if (isClassDay) days.push({ date, weekday });
  }
  return days;
}

module.exports = { dayRules, classDaysUntil };
