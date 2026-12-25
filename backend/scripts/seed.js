// Fake demo data only. The logins are listed in the README.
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
const { seedAttendance } = require('./demoAttendance');
const { seedRequests } = require('./demoRequests');
const { demoState, seedDemo } = require('../src/services/setupService');

const PASSWORD = 'Campus-Demo-1';
const at = (name) => `${name}@nit.example`;

const demo = {
  password: PASSWORD,
  admin: { email: at('admin'), fullName: 'Demo Admin' },
  departmentList: [
    { code: 'CSE', name: 'Computer Science and Engineering' },
    { code: 'ECE', name: 'Electronics and Communication Engineering' },
    { code: 'ME', name: 'Mechanical Engineering' },
  ],
  facultyList: [
    { code: 'F001', email: at('hod.cse'), fullName: 'Demo HOD Computer Science', department: 'CSE', designation: 'Professor', isHod: true },
    { code: 'F002', email: at('hod.ece'), fullName: 'Demo HOD Electronics', department: 'ECE', designation: 'Professor', isHod: true },
    { code: 'F003', email: at('hod.me'), fullName: 'Demo HOD Mechanical', department: 'ME', designation: 'Professor', isHod: true },
    { code: 'F004', email: at('faculty1'), fullName: 'Demo Faculty One', department: 'CSE', designation: 'Associate Professor' },
    { code: 'F005', email: at('faculty2'), fullName: 'Demo Faculty Two', department: 'CSE', designation: 'Assistant Professor' },
    { code: 'F006', email: at('faculty3'), fullName: 'Demo Faculty Three', department: 'ECE', designation: 'Assistant Professor' },
    { code: 'F007', email: at('faculty4'), fullName: 'Demo Faculty Four', department: 'ME', designation: 'Assistant Professor' },
    { code: 'F008', email: at('newfaculty'), fullName: 'Demo New Faculty', department: 'ECE', designation: 'Assistant Professor', mustChangePassword: true },
  ],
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
  const requests = await seedRequests(ctx, at);
  return `Demo data added, with attendance for ${classes} classes and ${requests} correction requests. Log in as ${demo.admin.email} with password ${PASSWORD}.`;
}

main()
  .then((message) => console.log(message))
  .catch((err) => {
    console.error(`Seeding failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
