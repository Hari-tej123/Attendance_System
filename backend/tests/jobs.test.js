process.env.SMTP_URL = 'smtp://127.0.0.1:1';
const cron = require('node-cron');
const { useDatabase } = require('./helpers/app');
const startJobs = require('../src/jobs');

useDatabase();

test('all three jobs are scheduled in India time, run without error, and stop', async () => {
  const schedule = jest.spyOn(cron, 'schedule');
  const stop = startJobs();
  expect(schedule.mock.calls.map(([at, , options]) => [options.name, at, options.timezone])).toEqual([
    ['escalate requests', '*/15 * * * *', 'Asia/Kolkata'], ['check low attendance', '0 2 * * *', 'Asia/Kolkata'], ['send emails', '* * * * *', 'Asia/Kolkata']]);
  for (const { value: task } of schedule.mock.results) await task.execute();
  await stop();
});
