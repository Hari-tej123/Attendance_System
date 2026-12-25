const { pool, withTransaction } = require('../config/db');
const { ROLES, SESSION_STATUS: S } = require('../models/constants');
const { calendar, classTypes, semesters } = require('../repositories/academicRepositories');
const attendance = require('../repositories/attendanceRepository');
const offerings = require('../repositories/offeringRepository');
const policies = require('../repositories/policyRepository');
const { scopeOf } = require('./accessService');
const alerts = require('./alertService');
const audit = require('./auditService');
const { summarise } = require('./calculationService');
const { dayRules } = require('./classDays');
const { ensureReference } = require('./crudService');
const facultyService = require('./facultyService');
const notifications = require('./notificationService');
const studentService = require('./studentService');
const { badRequest, conflict, forbidden, notFound } = require('../utils/errors');
const { today, addDays } = require('../utils/dates');

const invalid = (field, message) => badRequest('VALIDATION_ERROR', message, [{ field, message }]);
const isAdmin = (ctx) => ctx.user.roles.includes(ROLES.ADMIN);

/** Administrators, or faculty assigned to the offering today. Seeing it, as an HOD does, is not enough. */
async function canMark(client, ctx, offeringId) {
  if (isAdmin(ctx)) return true;
  const { facultyId } = await scopeOf(ctx, client);
  return facultyId !== null && offerings.isAssigned(client, offeringId, facultyId, today());
}

async function ensureCanMark(client, ctx, offeringId) {
  if (!(await canMark(client, ctx, offeringId))) throw forbidden('NOT_ASSIGNED', 'Only faculty assigned to this course can do this.');
}

// ---- Which days have classes

const describeDay = async (client, semester, date) => dayRules(semester, date, await calendar.listOn(client, semester.id, date));

/** A faculty member's day: scheduled classes with their session, and any extra classes. */
async function listDay(ctx, { date = today() }) {
  const person = await facultyService.ownProfile(ctx);
  const scope = { all: false, departmentIds: [], facultyId: person.id, today: today() };
  const { items: sessions } = await attendance.list(pool, ctx.user.instituteId, scope, { from: date, to: date, page: 1, pageSize: 200 });
  const notices = [];
  const classes = [];
  const running = await semesters.listOn(pool, ctx.user.instituteId, date);
  for (const semester of running) {
    const day = await describeDay(pool, semester, date);
    if (day.notice) notices.push(day.notice);
    if (day.isClassDay) classes.push(...await attendance.listSlotsFor(pool, person.id, semester.id, date, day.weekday));
  }
  if (!running.length) notices.push('No semester runs on this date');
  // A class that was cancelled and then held again shows the one that was held.
  const inOrder = sessions.sort((a, b) => (a.status === S.CANCELLED) - (b.status === S.CANCELLED));
  const used = new Set();
  const scheduled = classes.map((c) => {
    const session = inOrder.find((s) => s.offeringId === c.offeringId && s.startTime === c.startTime);
    if (session) used.add(session.id);
    return { ...c, session: session ?? null };
  });
  const others = sessions.filter((s) => !used.has(s.id)).map((s) => ({
    slotId: s.slotId, offeringId: s.offeringId, startTime: s.startTime, endTime: s.endTime, courseCode: s.courseCode,
    courseName: s.courseName, section: s.section, classType: s.classType, classroom: null, isFinalized: true, session: s,
  }));
  return { date, notices, classes: [...scheduled, ...others].sort((a, b) => a.startTime.localeCompare(b.startTime)) };
}

// ---- Creating and reading sessions

/** Faculty can go back a limited number of days, for new classes and for submitting them. */
function verifyDate(ctx, policy, classDate) {
  if (classDate > today()) throw invalid('classDate', 'The class date cannot be in the future');
  if (!isAdmin(ctx) && classDate < addDays(today(), -policy.backdateLimitDays)) {
    throw conflict('BACKDATE_LIMIT', `Attendance can be recorded up to ${policy.backdateLimitDays} days back. Ask an administrator.`);
  }
}

const getPolicy = (client, ctx, offering) => policies.findById(client, ctx.user.instituteId, offering.policyId);

async function create(ctx, { offeringId, classDate, slotId, confirmDay, ...input }) {
  const id = await withTransaction(async (client) => {
    const visible = await offerings.findById(client, ctx.user.instituteId, offeringId, await scopeOf(ctx, client));
    if (!visible) throw notFound('Course offering');
    await ensureCanMark(client, ctx, offeringId);
    // The lock stops two overlapping classes from being created at the same moment.
    const [offering] = await offerings.lockMany(client, ctx.user.instituteId, [offeringId]);
    if (offering.status !== 'ACTIVE') throw conflict('OFFERING_CANCELLED', 'This offering is cancelled.');
    if (offering.semesterStatus === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
    if (!offering.finalizedAt) throw conflict('NOT_FINALIZED', 'Registrations must be finalised before attendance starts.');
    if (classDate < offering.semesterStart || classDate > offering.semesterEnd) throw invalid('classDate', 'Choose a date in the semester');
    verifyDate(ctx, await getPolicy(client, ctx, offering), classDate);

    const semester = await semesters.findById(client, ctx.user.instituteId, offering.semesterId);
    const day = await describeDay(client, semester, classDate);
    let session = { offeringId, classDate, topic: input.topic };
    if (slotId) {
      const slot = await attendance.findSlot(client, slotId, offeringId, classDate);
      if (!slot || slot.weekday !== day.weekday) throw invalid('slotId', 'This class is not in the timetable on that date');
      session = { ...session, slotId, classTypeId: slot.classTypeId, startTime: slot.startTime, endTime: slot.endTime };
    } else {
      const { classTypeId, startTime, endTime } = input;
      if (endTime <= startTime) throw invalid('endTime', 'The end must be after the start');
      await ensureReference(client, ctx, { repository: classTypes, label: 'class type' }, 'classTypeId', classTypeId);
      session = { ...session, classTypeId, startTime, endTime };
    }
    if (!day.isClassDay && !confirmDay) {
      throw conflict('NOT_A_CLASS_DAY', `${day.notice}. Was a class held on this day?`, { confirmable: true });
    }
    const existing = await attendance.findOverlap(client, session);
    if (existing) throw conflict('SESSION_EXISTS', 'This course already has a class at that time.', { sessionId: existing });

    const sessionId = await attendance.create(client, { ...session, createdBy: ctx.user.id });
    await audit.record(client, ctx, {
      action: 'SESSION_CREATED', entityType: 'attendance_session', entityId: sessionId,
      newValue: { ...session, ...(day.isClassDay ? {} : { confirmedOn: day.notice }) },
    });
    return sessionId;
  });
  return get(ctx, id);
}

const list = async (ctx, filters) => attendance.list(pool, ctx.user.instituteId, await scopeOf(ctx), filters);

async function getVisible(ctx, id, client = pool) {
  const session = await attendance.findById(client, ctx.user.instituteId, id, await scopeOf(ctx, client));
  if (!session) throw notFound('Class');
  return session;
}

/** Includes what this user may do now, so screens offer only that. The rules are checked again on use. */
async function get(ctx, id) {
  const session = await getVisible(ctx, id);
  const offering = await offerings.findById(pool, ctx.user.instituteId, session.offeringId);
  const policy = await getPolicy(pool, ctx, offering);
  const mayChange = session.semesterStatus !== 'CLOSED' && await canMark(pool, ctx, session.offeringId);
  const unlocked = session.status === S.SUBMITTED && !session.isLocked;
  return {
    ...session,
    defaultMark: policy.defaultMark,
    statuses: policy.statuses.filter((s) => s.isEnabled).map((s) => s.status),
    can: {
      submit: mayChange && session.status === S.OPEN,
      edit: mayChange && unlocked,
      lock: mayChange && unlocked,
      cancel: mayChange && (session.status === S.OPEN || unlocked),
      unlock: mayChange && isAdmin(ctx) && session.status === S.SUBMITTED && session.isLocked,
    },
  };
}

const listStudents = async (ctx, id) => attendance.listStudents(pool, await getVisible(ctx, id));
const listRecords = async (ctx, id) => (await listStudents(ctx, id)).filter((s) => s.recordId !== null);

// ---- Changing sessions

/**
 * Runs a change with the offering's registrations and the session locked, in that order. The
 * session is read again after the lock, so of two people at once the second sees the first's change.
 */
async function change(ctx, id, fn, { checkAlerts = true } = {}) {
  const { offeringId } = await getVisible(ctx, id);
  await withTransaction(async (client) => {
    await ensureCanMark(client, ctx, offeringId);
    await offerings.lockShared(client, offeringId);
    await attendance.lock(client, id);
    const session = await attendance.findById(client, ctx.user.instituteId, id);
    if (session.semesterStatus === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
    if (session.status === S.CANCELLED) throw conflict('SESSION_CANCELLED', 'This class was cancelled.');
    const offering = await offerings.findById(client, ctx.user.instituteId, offeringId);
    await fn(client, session, await getPolicy(client, ctx, offering));
  });
  if (checkAlerts) await alerts.checkSafely(offeringId);
  return get(ctx, id);
}

function ensureEditable(session) {
  if (session.status !== S.SUBMITTED) throw conflict('NOT_SUBMITTED', 'Attendance for this class has not been submitted.');
  if (session.isLocked) throw conflict('SESSION_LOCKED', 'Attendance for this class is locked. An administrator can unlock it.');
}

function ensureAllowed(policy, statuses) {
  const enabled = policy.statuses.filter((s) => s.isEnabled).map((s) => s.status);
  const refused = statuses.find((s) => !enabled.includes(s));
  if (refused) throw invalid('status', `${refused} is not used by this course's attendance policy`);
}

// notify: false is for the demo data, which adds weeks of classes at once.

/** Saves everyone at once. The students sent must be exactly the roster of the class date. */
const submit = (ctx, id, { records, topic }, { notify = true } = {}) => change(ctx, id, async (client, session, policy) => {
  if (session.status !== S.OPEN) throw conflict('ALREADY_SUBMITTED', `Attendance was already submitted by ${session.submittedByName}.`);
  verifyDate(ctx, policy, session.classDate);
  ensureAllowed(policy, records.map((r) => r.status));
  const roster = new Map((await attendance.listRoster(client, session.offeringId, session.classDate)).map((r) => [r.studentId, r.registrationId]));
  if (!roster.size) throw conflict('EMPTY_ROSTER', 'No students were registered on this date.');
  const sent = new Set(records.map((r) => r.studentId));
  if (sent.size !== records.length) throw invalid('records', 'A student appears more than once');
  const unexpected = [...sent].filter((s) => !roster.has(s));
  const missing = [...roster.keys()].filter((s) => !sent.has(s));
  if (unexpected.length || missing.length) {
    throw conflict('ROSTER_MISMATCH', 'The list of students has changed or is incomplete. Nothing was saved; reload it and check again.', { missing, unexpected });
  }
  await attendance.createRecords(client, { sessionId: id, offeringId: session.offeringId, markedBy: ctx.user.id },
    records.map((r) => ({ ...r, registrationId: roster.get(r.studentId) })));
  await attendance.markSubmitted(client, id, { userId: ctx.user.id, lockAfterHours: policy.lockAfterHours, topic });
  const counts = {};
  for (const { status } of records) counts[status] = (counts[status] ?? 0) + 1;
  await audit.record(client, ctx, {
    action: 'ATTENDANCE_SUBMITTED', entityType: 'attendance_session', entityId: id,
    oldValue: { status: S.OPEN }, newValue: { status: S.SUBMITTED, students: records.length, counts },
  });
  if (notify) await notifications.attendanceSubmitted(client, session, records);
}, { checkAlerts: notify });

/** Every changed record goes through here: the change and its audit entry are saved together. */
async function saveRecord(client, ctx, { id, sessionId, studentId, status: oldStatus }, { status, reason }) {
  await attendance.updateRecord(client, id, { status, markedBy: ctx.user.id });
  await audit.record(client, ctx, {
    action: 'ATTENDANCE_RECORD_UPDATED', entityType: 'attendance_record', entityId: id, reason,
    oldValue: { sessionId, studentId, status: oldStatus }, newValue: { sessionId, studentId, status },
  });
}

async function updateRecord(ctx, recordId, { status, reason }) {
  const found = await attendance.findRecord(pool, ctx.user.instituteId, recordId);
  if (!found) throw notFound('Attendance record');
  await change(ctx, found.sessionId, async (client, session, policy) => {
    ensureEditable(session);
    ensureAllowed(policy, [status]);
    const before = await attendance.findRecord(client, ctx.user.instituteId, recordId);
    if (before.status === status) throw conflict('NO_CHANGE', 'The student already has this status.');
    await saveRecord(client, ctx, before, { status, reason });
  });
  return attendance.findRecord(pool, ctx.user.instituteId, recordId);
}

/**
 * The change behind an approved request, in the caller's transaction. Unlike an edit it also applies
 * to a locked class. Returns false if the record already has the status.
 */
async function applyCorrection(client, ctx, { recordId, status, policy, reason }) {
  ensureAllowed(policy, [status]);
  const before = await attendance.findRecord(client, ctx.user.instituteId, recordId);
  if (before.status === status) return false;
  await saveRecord(client, ctx, before, { status, reason });
  return true;
}

/** For a student added to the course after the class was submitted: never automatic, always with a reason. */
const addMissing = (ctx, id, { studentId, status, reason }) => change(ctx, id, async (client, session, policy) => {
  ensureEditable(session);
  ensureAllowed(policy, [status]);
  const student = (await attendance.listStudents(client, session)).find((s) => s.studentId === studentId);
  if (!student) throw conflict('NOT_ON_ROSTER', 'This student was not registered for the course on that date.');
  if (student.recordId) throw conflict('RECORD_EXISTS', 'This student already has a record. Change it instead.');
  const { registrationId } = (await attendance.listRoster(client, session.offeringId, session.classDate)).find((r) => r.studentId === studentId);
  const { rows } = await attendance.createRecords(client,
    { sessionId: id, offeringId: session.offeringId, markedBy: ctx.user.id }, [{ studentId, registrationId, status }]);
  await audit.record(client, ctx, {
    action: 'ATTENDANCE_RECORD_ADDED', entityType: 'attendance_record', entityId: rows[0].id, reason,
    newValue: { sessionId: id, studentId, status },
  });
});

/** Records already saved are kept, but a cancelled class never counts. */
const cancel = (ctx, id, { reason }, { notify = true } = {}) => change(ctx, id, async (client, session) => {
  if (session.status === S.SUBMITTED) ensureEditable(session);
  await attendance.cancel(client, id, { userId: ctx.user.id, reason });
  await audit.record(client, ctx, {
    action: 'SESSION_CANCELLED', entityType: 'attendance_session', entityId: id, reason,
    oldValue: { status: session.status }, newValue: { status: S.CANCELLED },
  });
}, { checkAlerts: notify });

const lock = (ctx, id) => change(ctx, id, async (client, session) => {
  ensureEditable(session);
  await attendance.setLocked(client, id, ctx.user.id);
  await audit.record(client, ctx, {
    action: 'SESSION_LOCKED', entityType: 'attendance_session', entityId: id, oldValue: { locked: false }, newValue: { locked: true },
  });
}, { checkAlerts: false });

const unlock = (ctx, id, { reason }) => change(ctx, id, async (client, session, policy) => {
  if (session.status !== S.SUBMITTED || !session.isLocked) throw conflict('NOT_LOCKED', 'This class is not locked.');
  await attendance.unlock(client, id, policy.lockAfterHours);
  await audit.record(client, ctx, {
    action: 'SESSION_UNLOCKED', entityType: 'attendance_session', entityId: id, reason, oldValue: { locked: true }, newValue: { locked: false },
  });
}, { checkAlerts: false });

/** Each of a student's courses within the scope, counted by that offering's own policy. */
async function listCourses(student, scope) {
  return (await attendance.countsForStudent(pool, student.id, scope))
    .map(({ attended, total, ...course }) => ({ ...course, ...summarise(attended, total, course) }));
}

const listOwn = async (ctx) => listCourses(await studentService.ownProfile(ctx), { all: true });

module.exports = {
  listDay, create, list, get, listStudents, listRecords, submit, updateRecord, addMissing, cancel, lock, unlock, listOwn, listCourses, applyCorrection,
  ensureAllowed, ensureCanMark, getVisible, getPolicy,
};
