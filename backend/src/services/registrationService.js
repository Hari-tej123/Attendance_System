const { pool, withTransaction } = require('../config/db');
const { REGISTRATION_STATUS: S, ROLES } = require('../models/constants');
const offerings = require('../repositories/offeringRepository');
const registrations = require('../repositories/registrationRepository');
const students = require('../repositories/studentRepository');
const timetable = require('../repositories/timetableRepository');
const { scopeOf } = require('./accessService');
const audit = require('./auditService');
const facultyService = require('./facultyService');
const offeringService = require('./offeringService');
const engine = require('./registrationEngine');
const studentService = require('./studentService');
const { badRequest, conflict, forbidden, notFound } = require('../utils/errors');
const { today, later } = require('../utils/dates');

const invalid = (field, message) => badRequest('VALIDATION_ERROR', message, [{ field, message }]);
const list = async (ctx, filters) => registrations.list(pool, ctx.user.instituteId, await scopeOf(ctx), filters);

/** Registers one student, turning any problem into an error. */
async function registerOne(ctx, item, options) {
  return withTransaction(async (client) => {
    const { created, problems } = await engine.register(client, ctx, [item], options);
    if (problems.length) {
      const [{ code, message, overridable }] = problems;
      throw conflict(code, message, { overridable });
    }
    return registrations.findById(client, ctx.user.instituteId, created[0].id);
  });
}

const create = (ctx, { exceptionReason, ...item }) => registerOne(ctx, item, { source: 'ADMIN', exceptionReason });

/**
 * Bulk registration of students who match the offering's rules. The preview does the same work
 * and rolls it back, so what it reports is what will happen.
 */
async function bulk(ctx, { offeringId, studentIds, dryRun, exceptionReason }) {
  return withTransaction(async (client) => {
    const offering = await offeringService.lockOne(client, ctx, offeringId);
    const candidates = studentIds ?? (await students.findMatchingRules(client, offeringId)).map((s) => s.id);
    const items = candidates.map((studentId) => ({ offeringId, studentId }));
    const { created, problems } = await engine.register(client, ctx, items, { source: 'BULK', exceptionReason });
    if (!dryRun) {
      if (problems.length) {
        throw conflict('BULK_PROBLEMS', `Nothing was saved: ${problems.length} of ${items.length} students cannot be registered.`,
          problems.map((p) => ({ studentId: items[p.index].studentId, code: p.code, message: p.message, overridable: p.overridable })));
      }
      return { registered: created.length };
    }
    const byStudent = new Map(problems.map((p) => [items[p.index].studentId, p]));
    const people = await students.lockMany(client, ctx.user.instituteId, candidates);
    return {
      seatsLeft: offering.capacity - offering.activeCount - offering.pendingCount,
      students: people
        .filter((s) => byStudent.get(s.id)?.code !== 'DUPLICATE_REGISTRATION')
        .map((s) => ({
          id: s.id, rollNumber: s.rollNumber, fullName: s.fullName, departmentCode: s.departmentCode,
          semesterNo: s.currentSemesterNo, section: s.section,
          problem: byStudent.has(s.id)
            ? { code: byStudent.get(s.id).code, message: byStudent.get(s.id).message, overridable: byStudent.get(s.id).overridable } : null,
        })),
    };
  }, { dryRun });
}

/** Locks the offering, then the registration, and reads it again under the lock. */
async function lockRegistration(client, ctx, id) {
  const found = await registrations.findById(client, ctx.user.instituteId, id);
  if (!found) throw notFound('Registration');
  const offering = await offeringService.lockOne(client, ctx, found.offeringId);
  await registrations.lock(client, id);
  return { offering, registration: await registrations.findById(client, ctx.user.instituteId, id) };
}

async function decide(ctx, id, { approve, note }) {
  return withTransaction(async (client) => {
    const { offering, registration } = await lockRegistration(client, ctx, id);
    if (!ctx.user.roles.includes(ROLES.ADMIN)) {
      const me = await facultyService.ownProfile(ctx, client);
      // Before the semester starts, assignments are checked for its first day.
      const day = later(today(), offering.semesterStart);
      if (!(await offerings.isAssigned(client, offering.id, me.id, day))) throw notFound('Registration');
    }
    if (registration.status !== S.PENDING) throw conflict('ALREADY_DECIDED', 'This request has already been decided.');
    if (!approve && !note) throw invalid('note', 'Give a reason for the rejection');
    const history = await registrations.historyFor(client, offering.id, [registration.studentId]);
    const change = {
      status: approve ? S.ACTIVE : S.REJECTED,
      effectiveFrom: approve ? later(engine.defaultStart(offering), history.get(registration.studentId).lastEnded ?? '') : null,
    };
    await registrations.decide(client, id, { ...change, note, decidedBy: ctx.user.id });
    await audit.record(client, ctx, {
      action: approve ? 'REGISTRATION_APPROVED' : 'REGISTRATION_REJECTED', entityType: 'course_registration', entityId: id,
      oldValue: { status: registration.status }, newValue: change, reason: note,
    });
    return registrations.findById(client, ctx.user.instituteId, id);
  });
}

/** Never touches attendance: records already saved stay as they are. */
async function endRegistration(client, ctx, { offering, registration }, { reason, effectiveDate = today() }) {
  if (registration.status === S.PENDING) {
    await registrations.cancel(client, registration.id);
    await audit.record(client, ctx, {
      action: 'REGISTRATION_CANCELLED', entityType: 'course_registration', entityId: registration.id,
      oldValue: { status: S.PENDING }, newValue: { status: S.CANCELLED }, reason,
    });
    return;
  }
  if (registration.status !== S.ACTIVE) throw conflict('NOT_REGISTERED', 'This registration is not active.');
  if (effectiveDate > today()) throw invalid('effectiveDate', 'Choose today or an earlier date');
  // A withdrawal before the first class date leaves an empty period.
  const effectiveTo = later(effectiveDate, registration.effectiveFrom);
  await registrations.withdraw(client, registration.id, {
    effectiveTo, reason, withdrawnBy: ctx.user.id, exceptionReason: offering.finalizedAt ? reason : null,
  });
  await audit.record(client, ctx, {
    action: 'REGISTRATION_WITHDRAWN', entityType: 'course_registration', entityId: registration.id,
    oldValue: { status: S.ACTIVE, effectiveTo: null }, newValue: { status: S.WITHDRAWN, effectiveTo }, reason,
  });
}

async function withdraw(ctx, id, input) {
  return withTransaction(async (client) => {
    const found = await lockRegistration(client, ctx, id);
    offeringService.ensureSemesterOpen(found.offering);
    await endRegistration(client, ctx, found, input);
    return registrations.findById(client, ctx.user.instituteId, id);
  });
}

async function update(ctx, id, { exceptionReason, ...changes }) {
  return withTransaction(async (client) => {
    const { offering, registration } = await lockRegistration(client, ctx, id);
    offeringService.ensureSemesterOpen(offering);
    if (![S.PENDING, S.ACTIVE].includes(registration.status)) throw conflict('NOT_REGISTERED', 'This registration is not active.');
    if (offering.finalizedAt && !exceptionReason) {
      throw conflict('FINALIZED', 'Registrations are finalised. Give a reason to change this one.', { overridable: true });
    }
    const after = { category: registration.category, effectiveFrom: registration.effectiveFrom, ...changes };
    if (changes.effectiveFrom) {
      if (registration.status === S.PENDING) throw invalid('effectiveFrom', 'Approve the request first');
      if (changes.effectiveFrom < offering.semesterStart || changes.effectiveFrom > offering.semesterEnd) {
        throw invalid('effectiveFrom', 'Choose a date in the semester');
      }
      const history = await registrations.historyFor(client, offering.id, [registration.studentId]);
      const { lastEnded } = history.get(registration.studentId);
      if (lastEnded && changes.effectiveFrom < lastEnded) throw invalid('effectiveFrom', `Choose ${lastEnded} or later`);
    }
    await registrations.update(client, id, { ...after, exceptionReason });
    await audit.record(client, ctx, {
      action: 'REGISTRATION_UPDATED', entityType: 'course_registration', entityId: id, reason: exceptionReason,
      oldValue: { category: registration.category, effectiveFrom: registration.effectiveFrom }, newValue: after,
    });
    return registrations.findById(client, ctx.user.instituteId, id);
  });
}

/** All the offerings are finalised, or none. Those already finalised are left as they are. */
async function finalize(ctx, offeringIds) {
  return withTransaction(async (client) => {
    const ids = [...new Set(offeringIds)];
    const found = await offerings.lockMany(client, ctx.user.instituteId, ids);
    if (found.length !== ids.length) throw notFound('Course offering');
    const problems = found
      .filter((o) => o.pendingCount > 0 || o.status !== 'ACTIVE')
      .map((o) => ({
        offeringId: o.id,
        message: o.status !== 'ACTIVE' ? `${o.courseCode} is cancelled.` : `${o.courseCode} has ${o.pendingCount} pending requests.`,
      }));
    if (problems.length) throw conflict('CANNOT_FINALIZE', `Nothing was finalised. ${problems[0].message}`, problems);
    const open = found.filter((o) => !o.finalizedAt).map((o) => o.id);
    await offerings.finalize(client, open, ctx.user.id);
    await audit.recordMany(client, ctx, { action: 'REGISTRATIONS_FINALIZED', entityType: 'course_offering' },
      found.filter((o) => !o.finalizedAt).map((o) => ({ entityId: o.id, newValue: { activeRegistrations: o.activeCount } })));
    return { finalized: open.length, alreadyFinalized: ids.length - open.length };
  });
}

// ---- Student portal: the student always comes from the login.

async function listOwn(ctx) {
  const student = await studentService.ownProfile(ctx);
  return registrations.listForStudent(pool, student.id);
}

async function listAvailable(ctx) {
  const student = await studentService.ownProfile(ctx);
  const open = await offerings.listOpenForSelfRegistration(pool, student.id);
  const result = [];
  for (const offering of open) {
    if (offering.courseCategory === 'CORE') continue;
    const category = engine.eligibleCategory(offering, await offerings.listRules(pool, offering.id), student);
    if (!category) continue;
    const clash = (await timetable.studentClashes(pool, offering.id, [student.id])).get(student.id);
    result.push({
      id: offering.id, courseCode: offering.courseCode, courseName: offering.courseName, credits: offering.credits, category,
      departmentCode: offering.departmentCode, section: offering.section, term: offering.term, academicYear: offering.academicYear,
      facultyNames: offering.facultyNames, closesAt: offering.closesAt, requiresApproval: offering.requiresApproval,
      seatsLeft: Math.max(0, offering.capacity - offering.activeCount - offering.pendingCount), conflictsWith: clash ?? [],
    });
  }
  return result;
}

async function registerSelf(ctx, { offeringId, category }) {
  const student = await studentService.ownProfile(ctx);
  return registerOne(ctx, { offeringId, studentId: student.id, category }, { source: 'SELF' });
}

async function dropOwn(ctx, id) {
  const student = await studentService.ownProfile(ctx);
  return withTransaction(async (client) => {
    const found = await lockRegistration(client, ctx, id);
    if (found.registration.studentId !== student.id) throw notFound('Registration');
    if (found.registration.category === 'CORE') throw forbidden('CORE_COURSE', 'Core courses are changed by the academic office.');
    if (found.offering.finalizedAt || !found.offering.inRegistrationPeriod) {
      throw conflict('REGISTRATION_CLOSED', 'The deadline has passed. Contact the academic office.');
    }
    await endRegistration(client, ctx, found, { reason: 'Dropped by the student' });
    return registrations.findById(client, ctx.user.instituteId, id);
  });
}

module.exports = {
  list, create, bulk, decide, withdraw, update, finalize, listOwn, listAvailable, registerSelf, dropOwn,
};
