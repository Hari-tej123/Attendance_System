// Fictional demo data only. The logins are in demoPeople.js and the README.
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed: NODE_ENV is production.');
  process.exit(1);
}
const config = require('../src/config'); // also loads .env, which may set NODE_ENV
if (config.isProduction) {
  console.error('Refusing to seed: NODE_ENV is production.');
  process.exit(1);
}
const { pool } = require('../src/config/db');
const { seedAcademics } = require('./demoAcademics');
const people = require('./demoPeople');
const { seedAttendance } = require('./demoAttendance');
const { seedRequests } = require('./demoRequests');
const { demoState, seedDemo } = require('../src/services/setupService');

const PASSWORD = 'Campus-Demo-1';

const demo = {
  password: PASSWORD,
  admin: people.admin,
  departmentList: [
    { code: 'CSE', name: 'Computer Science and Engineering' },
    { code: 'ECE', name: 'Electronics and Communication Engineering' },
    { code: 'ME', name: 'Mechanical Engineering' },
  ],
  facultyList: people.faculty,
};

async function main() {
  const before = await demoState(demo.admin.email);
  if (before.state === 'complete') return 'Demo data is already there; nothing changed.';
  if (before.state === 'partial') {
    throw new Error('this database already has an academic year, so the demo semesters were not added. Use an empty database.');
  }
  await seedDemo(demo);
  const { ctx } = await demoState(demo.admin.email);
  if (!['academics', 'attendance'].includes(before.state)) await seedAcademics(ctx, demo);
  const classes = before.state === 'attendance' ? 0 : await seedAttendance(ctx);
  const requests = await seedRequests(ctx);
  return `Demo data added, with attendance for ${classes} classes and ${requests} correction requests. Log in as ${demo.admin.email} with password ${PASSWORD}.`;
}

main()
  .then((message) => console.log(message))
  .catch((err) => {
    console.error(`Seeding failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
