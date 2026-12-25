const cron = require('node-cron');
const config = require('../config');
const logger = require('../config/logger');
const alerts = require('../services/alertService');
const emails = require('../services/emailService');
const requests = require('../services/requestService');

// Every job can run twice, or on two servers at once, without harm.
const JOBS = [
  { name: 'escalate requests', at: '*/15 * * * *', run: requests.escalateOverdue },
  { name: 'check low attendance', at: '0 2 * * *', run: alerts.checkAll },
  config.smtpUrl && { name: 'send emails', at: '* * * * *', run: emails.sendPending },
].filter(Boolean);

/** Started by the server, not by the app, so tests have no timers. Returns a function that stops them. */
module.exports = function startJobs() {
  const running = new Set();
  const tasks = JOBS.map(({ name, at, run }) => cron.schedule(at, async () => {
    const job = run().catch((err) => logger.error({ err, job: name }, 'job failed'));
    running.add(job);
    await job;
    running.delete(job);
  }, { name, timezone: 'Asia/Kolkata', noOverlap: true }));
  return async () => {
    await Promise.all(tasks.map((t) => t.stop()));
    await Promise.all(running);
  };
};
