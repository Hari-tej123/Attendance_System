const { pool, withTransaction } = require('../config/db');
const { classTypes, classrooms, semesters } = require('../repositories/academicRepositories');
const departments = require('../repositories/departmentRepository');
const offerings = require('../repositories/offeringRepository');
const timetable = require('../repositories/timetableRepository');
const { scopeOf, ensureDepartment } = require('./accessService');
const audit = require('./auditService');
const { ensureReference } = require('./crudService');
const facultyService = require('./facultyService');
const studentService = require('./studentService');
const { badRequest, conflict, notFound } = require('../utils/errors');
const { today, later } = require('../utils/dates');

const invalid = (field, message) => badRequest('VALIDATION_ERROR', message, [{ field, message }]);
const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const FIELDS = ['offeringId', 'classTypeId', 'classroomId', 'facultyId', 'weekday', 'startTime', 'endTime'];
const pick = (slot, fields = FIELDS) => Object.fromEntries(fields.map((f) => [f, slot[f] ?? null]));

const list = async (ctx, filters) => timetable.list(pool, ctx.user.instituteId, await scopeOf(ctx), filters);

/** Faculty, room and same-offering overlaps block publishing. Shared students are a warning. */
async function conflictsOf(client, header) {
  const found = await timetable.findConflicts(client, header.id, header.semesterId);
  return found.flatMap((c) => {
    const when = `${DAYS[c.weekday]} ${c.startTime} to ${c.endTime}`;
    const pair = `${c.courseCode} and ${c.otherCourseCode}`;
    const base = { slotId: c.slotId, otherSlotId: c.otherSlotId };
    return [
      c.sameOffering && { ...base, type: 'OFFERING', blocking: true, message: `${c.courseCode} is scheduled twice on ${when}.` },
      c.room && { ...base, type: 'CLASSROOM', blocking: true, message: `${pair} both use room ${c.room} on ${when}.` },
      c.faculty.length && { ...base, type: 'FACULTY', blocking: true, message: `${c.faculty.join(', ')} teaches ${pair} on ${when}.` },
      c.students && { ...base, type: 'STUDENTS', blocking: false, message: `${c.students} student(s) take both ${pair} on ${when}.` },
    ].filter(Boolean);
  });
}

function ensureNoBlocking(conflicts) {
  const blocking = conflicts.filter((c) => c.blocking);
  if (blocking.length) throw conflict('TIMETABLE_CONFLICT', blocking[0].message, blocking);
}

async function getHeader(client, ctx, id) {
  const header = await timetable.findById(client, ctx.user.instituteId, id);
  if (!header) throw notFound('Timetable');
  return header;
}

async function details(client, header) {
  return { ...header, slots: await timetable.listSlots(client, header.id), conflicts: await conflictsOf(client, header) };
}

async function get(ctx, id) {
  const header = await getHeader(pool, ctx, id);
  ensureDepartment(await scopeOf(ctx), header.departmentId);
  return details(pool, header);
}

/** Locks the semester's timetables, applies the change, and refuses a conflict in a published one. */
async function change(ctx, id, fn) {
  return withTransaction(async (client) => {
    const { semesterId } = await getHeader(client, ctx, id);
    await timetable.lockSemester(client, semesterId);
    const header = await getHeader(client, ctx, id);
    if (header.semesterStatus === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
    await fn(client, header);
    const after = await details(client, await getHeader(client, ctx, id));
    if (after.status === 'PUBLISHED') ensureNoBlocking(after.conflicts);
    return after;
  });
}

async function create(ctx, { semesterId, departmentId }) {
  try {
    return await withTransaction(async (client) => {
      const semester = await ensureReference(client, ctx, { repository: semesters, label: 'semester' }, 'semesterId', semesterId);
      if (semester.status === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
      await ensureReference(client, ctx, { repository: departments, label: 'department' }, 'departmentId', departmentId);
      const id = await timetable.create(client, { semesterId, departmentId });
      await audit.record(client, ctx, {
        action: 'TIMETABLE_CREATED', entityType: 'timetable', entityId: id, newValue: { semesterId, departmentId },
      });
      return details(client, await getHeader(client, ctx, id));
    });
  } catch (err) {
    if (err.code !== '23505') throw err;
    throw conflict('DUPLICATE', 'This department already has a timetable for the semester.');
  }
}

async function verifySlot(client, ctx, header, slot, date) {
  if (slot.endTime <= slot.startTime) throw invalid('endTime', 'The end must be after the start');
  if (!header.workingWeekdays.includes(slot.weekday)) throw invalid('weekday', `${DAYS[slot.weekday]} is not a working day this semester`);
  const offering = await offerings.findById(client, ctx.user.instituteId, slot.offeringId);
  if (!offering || offering.status !== 'ACTIVE' || offering.semesterId !== header.semesterId || offering.departmentId !== header.departmentId) {
    throw invalid('offeringId', 'Choose an offering of this department and semester');
  }
  await ensureReference(client, ctx, { repository: classTypes, label: 'class type' }, 'classTypeId', slot.classTypeId);
  if (slot.classroomId) await ensureReference(client, ctx, { repository: classrooms, label: 'classroom' }, 'classroomId', slot.classroomId);
  if (slot.facultyId && !(await offerings.isAssigned(client, offering.id, slot.facultyId, date))) {
    throw invalid('facultyId', 'This faculty member is not assigned to the offering on that date');
  }
}

function verifyDate(header, date, field) {
  if (date < header.semesterStart || date > header.semesterEnd) throw invalid(field, 'Choose a date in the semester');
}

const addSlot = (ctx, id, input) => change(ctx, id, async (client, header) => {
  const effectiveFrom = input.effectiveFrom ?? header.semesterStart;
  verifyDate(header, effectiveFrom, 'effectiveFrom');
  await verifySlot(client, ctx, header, input, effectiveFrom);
  const slotId = await timetable.createSlot(client, { ...input, timetableId: id, effectiveFrom });
  await audit.record(client, ctx, {
    action: 'TIMETABLE_SLOT_ADDED', entityType: 'timetable_slot', entityId: slotId, newValue: { ...pick(input), effectiveFrom },
  });
});

async function getSlot(client, header, slotId) {
  const slot = await timetable.findSlot(client, header.id, slotId);
  if (!slot) throw notFound('Timetable slot');
  return slot;
}

/** A published slot keeps its past: the change starts on changeFrom, as a new slot. */
const updateSlot = (ctx, id, slotId, { changeFrom, ...changes }) => change(ctx, id, async (client, header) => {
  const before = await getSlot(client, header, slotId);
  const after = { ...pick(before), ...changes };
  const date = changeFrom ?? later(today(), before.effectiveFrom);
  await verifySlot(client, ctx, header, after, header.status === 'PUBLISHED' ? date : before.effectiveFrom);
  let entityId = slotId;
  if (header.status === 'DRAFT' || date === before.effectiveFrom) {
    await timetable.updateSlot(client, slotId, after);
  } else {
    verifyDate(header, date, 'changeFrom');
    if (date < before.effectiveFrom || (before.effectiveTo && date >= before.effectiveTo)) {
      throw invalid('changeFrom', 'Choose a date on which this slot runs');
    }
    await timetable.endSlot(client, slotId, date);
    entityId = await timetable.createSlot(client, { ...after, timetableId: id, effectiveFrom: date, effectiveTo: before.effectiveTo });
  }
  await audit.record(client, ctx, {
    action: 'TIMETABLE_SLOT_UPDATED', entityType: 'timetable_slot', entityId,
    oldValue: { slotId, ...pick(before) }, newValue: { ...after, from: header.status === 'DRAFT' ? before.effectiveFrom : date },
  });
});

/** Deletes a draft slot; a published one stops running on endDate. */
const removeSlot = (ctx, id, slotId, { endDate = today() }) => change(ctx, id, async (client, header) => {
  const before = await getSlot(client, header, slotId);
  const end = later(endDate, before.effectiveFrom);
  if (header.status === 'DRAFT') await timetable.removeSlot(client, slotId);
  else if (before.effectiveTo && before.effectiveTo <= end) throw conflict('ALREADY_ENDED', `This slot already ends on ${before.effectiveTo}.`);
  else await timetable.endSlot(client, slotId, end);
  await audit.record(client, ctx, {
    action: 'TIMETABLE_SLOT_REMOVED', entityType: 'timetable_slot', entityId: slotId,
    oldValue: pick(before), newValue: header.status === 'DRAFT' ? null : { effectiveTo: end },
  });
});

const publish = (ctx, id) => change(ctx, id, async (client, header) => {
  if (header.status === 'PUBLISHED') throw conflict('ALREADY_PUBLISHED', 'This timetable is already published.');
  if (!header.slotCount) throw conflict('EMPTY_TIMETABLE', 'Add at least one class first.');
  await timetable.publish(client, id, ctx.user.id);
  await audit.record(client, ctx, {
    action: 'TIMETABLE_PUBLISHED', entityType: 'timetable', entityId: id, oldValue: { status: 'DRAFT' }, newValue: { status: 'PUBLISHED' },
  });
});

async function personal(ctx, semesterId, load) {
  const id = semesterId ?? await semesters.findCurrent(pool, ctx.user.instituteId, today());
  const semester = id && await semesters.findById(pool, ctx.user.instituteId, id);
  if (!semester) return { semester: null, slots: [] };
  const { term, academicYear, startDate, endDate } = semester;
  return { semester: { id, term, academicYear, startDate, endDate }, slots: await load(id) };
}

async function forStudent(ctx, { semesterId }) {
  const student = await studentService.ownProfile(ctx);
  return personal(ctx, semesterId, (id) => timetable.listForStudent(pool, student.id, id, today()));
}

async function forFaculty(ctx, { semesterId }) {
  const person = await facultyService.ownProfile(ctx);
  return personal(ctx, semesterId, (id) => timetable.listForFaculty(pool, person.id, id, today()));
}

module.exports = { list, get, create, addSlot, updateSlot, removeSlot, publish, forStudent, forFaculty };
