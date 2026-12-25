const { createHash } = require('node:crypto');
const { pool, withTransaction } = require('../src/config/db');
const { semesters } = require('../src/repositories/academicRepositories');
const academic = require('../src/services/academicService');
const attendanceService = require('../src/services/attendanceService');
const audit = require('../src/services/auditService');
const timetableService = require('../src/services/timetableService');
const { today, addDays } = require('../src/utils/dates');

// Weeks of fictional attendance for the demo's published timetable, through the same service faculty
// use. The last two days are left for whoever tries the app. Running it again adds only what is
// missing, so a stopped run can be finished.

const AT_ONCE = 8;
const COURSES = /^(CSE|ECE|ME)(10[1-3]|20[1-3]|340|360|390)$/; // only courses the demo created

/**
 * In each batch the third student attends badly and the eighth is borderline. Built from roll numbers and
 * course codes, not database ids, so everyone who seeds on the same day gets the same marks.
 */
const RATES = [96, 91, 58, 88, 94, 79, 97, 71, 90, 85, 93];
function markFor(rollNumber, courseCode, classNumber) {
  const person = Number(rollNumber.slice(-3));
  const roll = createHash('sha256').update(`${rollNumber} ${courseCode} ${classNumber}`).digest().readUInt32BE(0) % 1000;
  if (roll < 10 * RATES[(person - 1) % RATES.length]) return roll % 53 === 0 ? 'ON_DUTY' : 'PRESENT';
  return roll % 13 === 0 ? 'EXCUSED' : 'ABSENT';
}

async function planClasses(ctx, semesterId) {
  const semester = await academic.semesters.get(ctx, semesterId);
  const events = (await academic.calendar.list(ctx, { semesterId, page: 1, pageSize: 1000 })).items;
  const slots = [];
  for (const { id, status } of await timetableService.list(ctx, { semesterId })) {
    if (status === 'PUBLISHED') slots.push(...(await timetableService.get(ctx, id)).slots.filter((s) => COURSES.test(s.courseCode)));
  }
  const byOffering = new Map();
  for (let date = semester.startDate; date < addDays(today(), -1); date = addDays(date, 1)) {
    const on = (type) => events.find((e) => e.eventType === type && e.startDate <= date && date <= e.endDate);
    const actual = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
    const extra = on('WORKING_DAY');
    if (!extra && (on('HOLIDAY') || on('EXAM_PERIOD') || !semester.workingWeekdays.includes(actual))) continue;
    const weekday = extra?.followsWeekday ?? actual;
    for (const slot of slots) {
      const runs = slot.weekday === weekday && slot.effectiveFrom <= date && (!slot.effectiveTo || date < slot.effectiveTo);
      if (runs) byOffering.set(slot.offeringId, [...(byOffering.get(slot.offeringId) ?? []), { slot, date }]);
    }
  }
  return [...byOffering.values()];
}

/** ctx acts as the demo administrator, who may go back further than faculty. Returns the number of classes added. */
async function seedAttendance(ctx) {
  const semesterId = await semesters.findCurrent(pool, ctx.user.instituteId, today());
  const queue = semesterId ? await planClasses(ctx, semesterId) : [];
  const lockBefore = addDays(today(), -7);
  let added = 0;

  async function hold({ slot, date }, number, sessions) {
    const existing = sessions.find((s) => s.classDate === date && s.startTime === slot.startTime);
    if (existing && existing.status !== 'OPEN') return;
    const { id } = existing ?? await attendanceService.create(ctx, { offeringId: slot.offeringId, slotId: slot.id, classDate: date });
    if (number === 9) {
      await attendanceService.cancel(ctx, id, { reason: 'Demo: faculty on leave' }, { notify: false });
      return;
    }
    const roster = (await attendanceService.listStudents(ctx, id)).filter((s) => s.onRoster);
    await attendanceService.submit(ctx, id, {
      records: roster.map((s) => ({ studentId: s.studentId, status: markFor(s.rollNumber, slot.courseCode, number) })), topic: `Demo topic ${number}`,
    }, { notify: false });
    added += 1;
    if (date < lockBefore) await attendanceService.lock(ctx, id);
  }

  // Offerings run side by side, the classes of each in order.
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let classes = queue.shift(); classes; classes = queue.shift()) {
      const { offeringId } = classes[0].slot;
      const { items } = await attendanceService.list(ctx, { offeringId, page: 1, pageSize: 1000 });
      for (const [i, item] of classes.entries()) await hold(item, i + 1, items);
    }
  }));
  await withTransaction((client) => audit.record(client, ctx, {
    action: 'DEMO_ATTENDANCE_SEEDED', entityType: 'institute', entityId: ctx.user.instituteId, newValue: { classes: added },
  }));
  return added;
}

module.exports = { seedAttendance };
