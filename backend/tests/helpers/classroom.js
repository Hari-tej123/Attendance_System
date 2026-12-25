const { created, done } = require('./campus');
const { today, addDays } = require('../../src/utils/dates');

const LETTER = { P: 'PRESENT', A: 'ABSENT', D: 'ON_DUTY', E: 'EXCUSED' };

/** Makes every weekday a class day, so tests do not depend on the day they run. */
async function prepare(c) {
  await c.admin.patch(`/semesters/${c.semester.id}`, { workingWeekdays: [1, 2, 3, 4, 5, 6, 7] }).expect(200);
  c.theory = (await c.admin.get('/class-types')).body.data.find((t) => t.code === 'THEORY').id;
}

/** A finalised offering with a teacher and one student per department named in `from`. */
async function classroom(c, department, from, { person, ...options } = {}) {
  const offering = await c.offering({ department, rules: [...new Set(from)].map((d) => ({ category: 'CORE', departmentId: c.departments[d].id })), ...options });
  const teacherProfile = person ?? await c.faculty(department);
  await c.admin.post(`/course-offerings/${offering.id}/faculty`, { facultyId: teacherProfile.id }).expect(201);
  const students = [];
  for (const d of from) students.push(await c.student(d));
  await done(c.admin.post('/registrations/bulk', { offeringId: offering.id, studentIds: students.map((s) => s.id) }));
  await c.finalize(offering);
  return { offering, person: teacherProfile, students, teacher: await c.as(teacherProfile) };
}

const open = (c, { offering }, props = {}) => created(c.admin.post('/attendance/sessions', {
  offeringId: offering.id, classDate: addDays(today(), -1), startTime: '09:00', endTime: '10:00', classTypeId: c.theory, ...props,
}));
/** Holds one class. marks: one letter per student. */
async function hold(c, room, marks, props) {
  const session = await open(c, room, props);
  await created(c.admin.post(`/attendance/sessions/${session.id}/records`, { records: room.students.map((s, i) => ({ studentId: s.id, status: LETTER[marks[i]] })) }));
  return session;
}

module.exports = { prepare, classroom, open, hold };
