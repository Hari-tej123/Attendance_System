const { students } = require('./demoPeople');
const { withTransaction } = require('../src/config/db');
const { ROLES } = require('../src/models/constants');
const audit = require('../src/services/auditService');
const academic = require('../src/services/academicService');
const departmentService = require('../src/services/departmentService');
const externalService = require('../src/services/externalService');
const facultyService = require('../src/services/facultyService');
const offeringService = require('../src/services/offeringService');
const registrationService = require('../src/services/registrationService');
const studentService = require('../src/services/studentService');
const timetableService = require('../src/services/timetableService');
const passwords = require('../src/services/passwordService');
const { today, addDays } = require('../src/utils/dates');

// Fictional academic data, made through the same services as real data so that every rule applies.
// Dates are relative to the day it runs: one semester is under way and the next one is open for
// registration.

const PER_BATCH = 11;
const CORE = {
  CSE: ['Data Structures', 'Digital Logic', 'Discrete Mathematics', 'Programming Fundamentals', 'Engineering Mathematics', 'Computing Workshop'],
  ECE: ['Signals and Systems', 'Analog Circuits', 'Network Theory', 'Basic Electronics', 'Applied Mathematics', 'Electronics Workshop'],
  ME: ['Thermodynamics', 'Strength of Materials', 'Fluid Mechanics', 'Engineering Drawing', 'Applied Physics', 'Mechanical Workshop'],
};
// Six periods, one per core course of a department, so nobody is ever in two places at once.
const PERIODS = [['09:00', '10:00'], ['10:00', '11:00'], ['11:00', '12:00'], ['14:00', '15:00'], ['15:00', '16:00'], ['16:00', '17:00']];

const instant = (date) => `${date}T09:00:00+05:30`;
const everything = { page: 1, pageSize: 1000 };

async function addStudents(ctx, batches, passwordHash) {
  const byBatch = {};
  let n = 0;
  await withTransaction(async (client) => {
    for (const batch of batches) {
      byBatch[batch.key] = [];
      for (let i = 1; i <= PER_BATCH; i += 1) {
        byBatch[batch.key].push(await studentService.createIn(client, ctx, {
          rollNumber: `${batch.code}${String(batch.admissionYear).slice(2)}${String(i).padStart(3, '0')}`,
          fullName: students[n].fullName, email: students[n].email,
          batchId: batch.id, currentSemesterNo: batch.semesterNo, section: 'A',
        }, { passwordHash, mustChangePassword: false }));
        n += 1;
      }
    }
  });
  return byBatch;
}

/** ctx acts as the demo administrator. */
async function seedAcademics(ctx, { password }) {
  const day = today();
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
  const start = addDays(day, 1 - weekday - 56);
  const end = addDays(start, 18 * 7 - 1);
  const nextStart = addDays(end, 15);
  const nextEnd = addDays(nextStart, 18 * 7 - 1);
  const firstYear = Number(start.slice(0, 4));

  const departments = Object.fromEntries((await departmentService.list(ctx, everything)).items.map((d) => [d.code, d]));
  const staff = Object.fromEntries((await facultyService.list(ctx, everything)).items.map((f) => [f.facultyCode, f.id]));
  const types = Object.fromEntries((await academic.classTypes.list(ctx, everything)).items.map((t) => [t.code, t.id]));
  const teachers = { CSE: [staff.F001, staff.F004, staff.F005], ECE: [staff.F002, staff.F006, staff.F008], ME: [staff.F003, staff.F007] };

  const year = await academic.academicYears.create(ctx, {
    name: `${firstYear}-${firstYear + 1}`, startDate: addDays(start, -21), endDate: addDays(nextEnd, 21),
  });
  const current = await academic.semesters.create(ctx, {
    academicYearId: year.id, term: 'ODD', startDate: start, endDate: end, status: 'ACTIVE',
    registrationOpensAt: instant(addDays(start, -14)), registrationClosesAt: instant(addDays(start, 7)),
  });
  const next = await academic.semesters.create(ctx, {
    academicYearId: year.id, term: 'EVEN', startDate: nextStart, endDate: nextEnd, status: 'PLANNED',
    registrationOpensAt: instant(addDays(day, -3)), registrationClosesAt: instant(addDays(day, 28)),
  });
  const holiday = addDays(start, 17);
  await academic.calendar.create(ctx, { semesterId: current.id, eventType: 'HOLIDAY', title: 'Demo Festival', startDate: holiday, endDate: holiday });
  const saturday = addDays(start, 26);
  await academic.calendar.create(ctx, {
    semesterId: current.id, eventType: 'WORKING_DAY', title: 'Saturday with Friday classes', startDate: saturday, endDate: saturday, followsWeekday: 5,
  });
  await academic.calendar.create(ctx, {
    semesterId: current.id, eventType: 'EXAM_PERIOD', title: 'End-semester exams', startDate: addDays(end, -13), endDate: end,
  });

  const rooms = {};
  const batches = [];
  for (const code of Object.keys(CORE)) {
    rooms[code] = {
      hall: (await academic.classrooms.create(ctx, { code: `${code}-101`, building: `${code} Block`, capacity: 80 })).id,
      lab: (await academic.classrooms.create(ctx, { code: `${code}-LAB`, building: `${code} Block`, capacity: 40 })).id,
    };
    const programme = await academic.programmes.create(ctx, {
      departmentId: departments[code].id, code: 'BTECH', name: `B.Tech ${departments[code].name}`, durationSemesters: 8,
    });
    for (const [offset, semesterNo] of [[-1, 3], [0, 1]]) {
      const admissionYear = firstYear + offset;
      const batch = await academic.batches.create(ctx, { programmeId: programme.id, admissionYear, name: `${code} ${admissionYear}` });
      batches.push({ ...batch, code, admissionYear, semesterNo, key: `${code}${semesterNo}` });
    }
  }
  const batchId = Object.fromEntries(batches.map((b) => [b.key, b.id]));
  const people = await addStudents(ctx, batches, await passwords.hash(password));

  const courses = {};
  const course = async (department, code, name, category, credits = 3) => {
    courses[code] = await academic.courses.create(ctx, { departmentId: departments[department].id, code, name, category, credits });
  };
  const offer = async (code, semester, { facultyId, rules, capacity = 60, ...rest }) => {
    const offering = await offeringService.create(ctx, { courseId: courses[code].id, semesterId: semester.id, capacity, ...rest });
    await offeringService.assignFaculty(ctx, offering.id, { facultyId });
    if (rules) await offeringService.setRules(ctx, offering.id, rules);
    return offering;
  };

  const slots = { CSE: [], ECE: [], ME: [] };
  const slot = (department, offering, weekdayNo, [startTime, endTime], room = 'hall', type = 'THEORY') => slots[department].push({
    offeringId: offering.id, classTypeId: types[type], classroomId: rooms[department][room], weekday: weekdayNo, startTime, endTime,
  });
  const finished = [];
  const enrol = async (offering, studentIds) => {
    await registrationService.bulk(ctx, { offeringId: offering.id, studentIds, dryRun: false });
    finished.push(offering.id);
  };

  for (const [department, names] of Object.entries(CORE)) {
    for (const [i, name] of names.entries()) {
      const key = `${department}${i < 3 ? 3 : 1}`;
      const code = `${department}${i < 3 ? 201 + i : 98 + i}`;
      await course(department, code, name, 'CORE', i % 3 === 0 ? 4 : 3);
      const offering = await offer(code, current, {
        facultyId: teachers[department][i % teachers[department].length], batchId: batchId[key], section: 'A',
        rules: [{ category: 'CORE', batchId: batchId[key] }],
      });
      for (const d of [1, 3, 5]) slot(department, offering, d, PERIODS[i]);
      if (i === 0) slot(department, offering, 2, ['09:00', '12:00'], 'lab', 'LABORATORY');
      if (i === 3) slot(department, offering, 2, ['14:00', '17:00'], 'lab', 'LABORATORY');
      await enrol(offering, people[key]);
    }
  }

  // Electives this semester, taken across departments by second-year students.
  await course('CSE', 'CSE340', 'Introduction to Artificial Intelligence', 'OPEN_ELECTIVE');
  await course('ECE', 'ECE340', 'Electronics for Everyone', 'OPEN_ELECTIVE');
  await course('CSE', 'CSE390', 'NPTEL: Programming in Python', 'NPTEL');
  await course('ECE', 'ECE360', 'Minor: Internet of Things', 'MINOR');
  const ai = await offer('CSE340', current, { facultyId: staff.F004, capacity: 40 });
  const electronics = await offer('ECE340', current, { facultyId: staff.F006, capacity: 40 });
  const python = await offer('CSE390', current, { facultyId: staff.F005, deliveryMode: 'HYBRID', rules: [{ category: 'NPTEL', semesterNo: 3 }] });
  const minor = await offer('ECE360', current, {
    facultyId: staff.F002, capacity: 20,
    rules: [{ category: 'MINOR', batchId: batchId.CSE3 }, { category: 'MINOR', batchId: batchId.ME3 }],
  });
  for (const period of [PERIODS[0], PERIODS[1]]) {
    slot('CSE', ai, 4, period);
    slot('ECE', electronics, 4, period);
  }
  slot('CSE', python, 4, ['14:00', '16:00']);
  slot('ECE', minor, 4, ['16:00', '18:00'], 'lab', 'LABORATORY');
  await enrol(ai, [...people.ECE3, ...people.ME3.slice(0, 5)]);
  await enrol(electronics, [...people.CSE3, ...people.ME3.slice(5)]);
  await enrol(python, [...people.CSE3.slice(0, 5), ...people.ECE3.slice(0, 5), ...people.ME3.slice(0, 5)]);
  await enrol(minor, [...people.CSE3.slice(3, 7), ...people.ME3.slice(3, 7)]);

  await registrationService.finalize(ctx, finished);
  const { items } = await registrationService.list(ctx, { ...everything, offeringId: python.id });
  await registrationService.withdraw(ctx, items.at(-1).id, { reason: 'Demo: changed to another course', effectiveDate: addDays(day, -14) });

  for (const [department, list] of Object.entries(slots)) {
    const table = await timetableService.create(ctx, { semesterId: current.id, departmentId: departments[department].id });
    for (const s of list) await timetableService.addSlot(ctx, table.id, s);
    await timetableService.publish(ctx, table.id);
  }

  // Next semester: open for students to register now. The seats of one elective are nearly gone.
  await course('CSE', 'CSE345', 'Web Technologies', 'OPEN_ELECTIVE');
  await course('ME', 'ME350', 'Robotics for All', 'OPEN_ELECTIVE');
  await course('ECE', 'ECE391', 'NPTEL: Digital Communication', 'NPTEL');
  const web = await offer('CSE345', next, { facultyId: staff.F004, capacity: 3 });
  const robotics = await offer('ME350', next, { facultyId: staff.F007, capacity: 30, requiresApproval: true });
  await offer('ECE391', next, { facultyId: staff.F006, rules: [{ category: 'NPTEL', semesterNo: 3 }] });
  await registrationService.bulk(ctx, { offeringId: web.id, studentIds: people.ECE3.slice(9), dryRun: false });
  for (const id of people.CSE3.slice(8, 10)) {
    const student = await studentService.get(ctx, id);
    const own = { ...ctx, user: { id: student.userId, instituteId: ctx.user.instituteId, roles: [ROLES.STUDENT] } };
    await registrationService.registerSelf(own, { offeringId: robotics.id });
  }

  const external = await academic.externalCourses.create(ctx, { provider: 'NPTEL', code: 'DEMO-CS01', title: 'Demo: Cloud Computing', durationWeeks: 12 });
  const enrolments = [];
  for (const id of people.CSE3.slice(0, 2)) {
    const { rollNumber } = await studentService.get(ctx, id);
    enrolments.push(await externalService.enrol(ctx, { externalCourseId: external.id, rollNumber, semesterId: current.id }));
  }
  await externalService.complete(ctx, enrolments[0].id, { completedOn: addDays(day, -2), score: 78, certificateNo: 'DEMO-0001' });

  await withTransaction((client) => audit.record(client, ctx, {
    action: 'DEMO_SEEDED', entityType: 'institute', entityId: ctx.user.instituteId, newValue: { students: batches.length * PER_BATCH },
  }));
}

module.exports = { seedAcademics };
