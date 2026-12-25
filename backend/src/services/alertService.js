const { pool, withTransaction } = require('../config/db');
const logger = require('../config/logger');
const alerts = require('../repositories/alertRepository');
const statistics = require('../repositories/statisticsRepository');
const { percentageOf } = require('./calculationService');
const notifications = require('./notificationService');

/**
 * Compares everyone in a course with its thresholds and notifies those who dropped below one. An
 * open alert remembers that a student was told, so each drop is reported once; recovering closes it.
 */
async function check(offeringId) {
  await withTransaction(async (client) => {
    const course = await alerts.findOffering(client, offeringId);
    if (!course) return;
    const { items } = await statistics.listEnrolments(client, course.semesterId, { all: true }, { offeringId, page: 1, pageSize: 100_000 });
    const counted = items.filter((s) => s.total >= course.minClasses);
    const below = counted.filter((s) => s.standing === 'BELOW').map((s) => s.studentId);
    const close = counted.filter((s) => s.standing === 'WARNING').map((s) => s.studentId);
    await alerts.clearExcept(client, offeringId, 'CRITICAL', below);
    await alerts.clearExcept(client, offeringId, 'WARNING', [...below, ...close]);
    const critical = await alerts.open(client, offeringId, 'CRITICAL', below);
    // Someone below the requirement has passed the warning level too; opening it without a message
    // means that rising back to it later is not reported as a new drop.
    await alerts.open(client, offeringId, 'WARNING', below);
    const warning = await alerts.open(client, offeringId, 'WARNING', close);
    const percent = new Map(counted.map((s) => [s.studentId, percentageOf(s.attended, s.total)]));
    await notifications.lowAttendance(client, course, [...critical, ...warning].map((a) => ({ ...a, percentage: percent.get(a.studentId) })));
  });
}

/** After a saved change: a failure here must not look like a failed save. The nightly check catches up. */
async function checkSafely(offeringId) {
  try {
    await check(offeringId);
  } catch (err) {
    logger.error({ err, offeringId }, 'low attendance check failed');
  }
}

/** Every running course, to pick up changed policies and anything missed. */
async function checkAll() {
  for (const id of await alerts.listOfferings(pool)) await checkSafely(id);
}

module.exports = { check, checkSafely, checkAll };
