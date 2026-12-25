process.env.SMTP_URL = 'smtp://mail.invalid';
const { pool, createUser, useDatabase } = require('./helpers/app');
const { sendPending } = require('../src/services/emailService');

useDatabase();
const add = (userId, title) => pool.query("INSERT INTO notifications (user_id, type, title, body, link, email_status) VALUES ($1, 'LOW_ATTENDANCE', $2, 'Body', '#/home', 'PENDING')", [userId, title]);
const state = async (title) => (await pool.query('SELECT email_status, email_attempts FROM notifications WHERE title = $1', [title])).rows[0];

test('waiting emails are sent once, retried after a failure, and skipped for inactive accounts', async () => {
  const user = await createUser('reader@campusattend.example', ['STUDENT']);
  const gone = await createUser('gone@campusattend.example', ['STUDENT'], { status: 'INACTIVE' });
  await add(user, 'good');
  await add(user, 'bad');
  await add(gone, 'inactive');
  const sent = [];
  const transport = { sendMail: async (mail) => { if (mail.subject === 'bad') throw new Error('refused'); await new Promise((r) => { setTimeout(r, 50); }); sent.push(mail); } };
  await Promise.all([sendPending(transport), sendPending(transport)]);
  expect(sent).toEqual([expect.objectContaining({ to: 'reader@campusattend.example', subject: 'good', text: expect.stringContaining('/#/home') })]);
  expect(await state('good')).toMatchObject({ email_status: 'SENT' });
  expect(await state('inactive')).toMatchObject({ email_status: 'NONE' });
  for (let i = 0; i < 5; i += 1) await sendPending(transport);
  expect(await state('bad')).toEqual({ email_status: 'FAILED', email_attempts: 5 });
  expect(sent).toHaveLength(1);
});
