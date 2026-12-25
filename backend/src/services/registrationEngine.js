const { USER_STATUS, REGISTRATION_STATUS } = require('../models/constants');
const offerings = require('../repositories/offeringRepository');
const registrations = require('../repositories/registrationRepository');
const students = require('../repositories/studentRepository');
const timetable = require('../repositories/timetableRepository');
const audit = require('./auditService');
const { today, later } = require('../utils/dates');

const problem = (code, message, overridable = false) => ({ code, message, overridable });

const matches = (rule, student) =>
  (!rule.departmentId || rule.departmentId === student.departmentId)
  && (!rule.programmeId || rule.programmeId === student.programmeId)
  && (!rule.batchId || rule.batchId === student.batchId)
  && (!rule.semesterNo || rule.semesterNo === student.currentSemesterNo)
  && (!rule.section || rule.section === student.section);

/**
 * The category under which a student may take an offering, or null if not eligible. An open
 * elective without rules is open to every other department. Its own department's students need a
 * rule that names them.
 */
function eligibleCategory(offering, rules, student, wanted) {
  const isOpenElective = offering.courseCategory === 'OPEN_ELECTIVE';
  const isOwnDepartment = student.departmentId === offering.departmentId;
  if (!rules.length && isOpenElective && !isOwnDepartment) {
    return !wanted || wanted === 'OPEN_ELECTIVE' ? 'OPEN_ELECTIVE' : null;
  }
  const usable = rules.filter((rule) => matches(rule, student)
    && !(rule.category === 'OPEN_ELECTIVE' && isOwnDepartment && !rule.departmentId && !rule.programmeId && !rule.batchId));
  return (wanted ? usable.find((r) => r.category === wanted) : usable[0])?.category ?? null;
}

function offeringProblem(offering, isSelf) {
  if (offering.status !== 'ACTIVE') return problem('OFFERING_CANCELLED', 'This offering is cancelled.');
  if (offering.semesterStatus === 'CLOSED') return problem('SEMESTER_CLOSED', 'This semester is closed.');
  if (isSelf && offering.courseCategory === 'CORE') return problem('CORE_COURSE', 'Core courses are assigned by the academic office.');
  if (offering.finalizedAt) return problem('FINALIZED', 'Registrations for this offering are finalised.', !isSelf);
  if (isSelf && !offering.inRegistrationPeriod) return problem('REGISTRATION_CLOSED', 'Registration is not open for this course.');
  return null;
}

/** Before finalisation a registration covers the whole semester; after it, from today. */
const defaultStart = (offering) =>
  (offering.finalizedAt ? later(today(), offering.semesterStart) : offering.semesterStart);

/**
 * The single way registrations are created: by students, one at a time or in bulk by an
 * administrator, and by import. Call it inside a transaction and roll back if it returns
 * problems the caller will not accept.
 *
 * items: [{ offeringId, studentId, category?, effectiveFrom? }]
 * An exceptionReason (administrators only) overrides finalisation, eligibility and timetable
 * problems. Nothing overrides capacity or duplicates.
 *
 * Returns { created, problems: [{ index, code, message, overridable }] }.
 */
async function register(client, ctx, items, { source, exceptionReason = null }) {
  const isSelf = source === 'SELF';
  const problems = [];
  const toCreate = [];
  const report = (index, found) => problems.push({ index, ...found });

  // Lock order: offerings, then students, each by id.
  const locked = await offerings.lockMany(client, ctx.user.instituteId, [...new Set(items.map((i) => i.offeringId))]);
  const people = await students.lockMany(client, ctx.user.instituteId, [...new Set(items.map((i) => i.studentId))]);
  const offeringById = new Map(locked.map((o) => [o.id, o]));
  const studentById = new Map(people.map((s) => [s.id, s]));
  const groups = Map.groupBy(items.map((item, index) => ({ ...item, index })), (i) => i.offeringId);

  for (const offeringId of [...groups.keys()].sort((a, b) => a - b)) {
    const group = groups.get(offeringId);
    const offering = offeringById.get(offeringId);
    if (!offering) {
      group.forEach((i) => report(i.index, problem('OFFERING_NOT_FOUND', 'Course offering not found.')));
      continue;
    }
    const blocked = offeringProblem(offering, isSelf);
    if (blocked && !(blocked.overridable && exceptionReason)) {
      group.forEach((i) => report(i.index, blocked));
      continue;
    }

    const ids = group.map((i) => i.studentId);
    const rules = await offerings.listRules(client, offeringId);
    const history = await registrations.historyFor(client, offeringId, ids);
    const clashes = await timetable.studentClashes(client, offeringId, ids);
    const seen = new Set();
    let seats = offering.capacity - offering.activeCount - offering.pendingCount;
    const accepted = [];

    for (const item of group) {
      const student = studentById.get(item.studentId);
      const past = history.get(item.studentId);
      const overridden = Boolean(blocked);
      const fail = (...args) => report(item.index, problem(...args));

      if (!student) { fail('STUDENT_NOT_FOUND', 'Student not found.'); continue; }
      if (student.status !== USER_STATUS.ACTIVE) { fail('STUDENT_INACTIVE', `${student.rollNumber} is inactive.`); continue; }
      if (past?.isLive || seen.has(student.id)) {
        fail('DUPLICATE_REGISTRATION', `${student.rollNumber} is already registered for ${offering.courseCode}.`);
        continue;
      }
      seen.add(student.id);

      const category = eligibleCategory(offering, rules, student, item.category);
      const clash = clashes.get(student.id);
      if (!category && !exceptionReason) {
        fail('NOT_ELIGIBLE', `${student.rollNumber} is not eligible for ${offering.courseCode}.`, !isSelf);
        continue;
      }
      if (clash && !exceptionReason) {
        fail('TIMETABLE_CONFLICT', `${offering.courseCode} overlaps ${clash.join(', ')} in the timetable.`, !isSelf);
        continue;
      }

      const earliest = past?.lastEnded ?? offering.semesterStart;
      if (item.effectiveFrom && (item.effectiveFrom < offering.semesterStart || item.effectiveFrom > offering.semesterEnd)) {
        fail('DATE_OUTSIDE_SEMESTER', `The start date must be from ${offering.semesterStart} to ${offering.semesterEnd}.`);
        continue;
      }
      if (item.effectiveFrom && item.effectiveFrom < earliest) {
        fail('DATES_OVERLAP', `${student.rollNumber} was registered until ${earliest}. Choose that date or later.`);
        continue;
      }
      if (seats <= 0) { fail('CAPACITY_FULL', `${offering.courseCode} has no seats left.`); continue; }
      seats -= 1;

      const isPending = isSelf && offering.requiresApproval;
      accepted.push({
        studentId: student.id, offeringId, source, requestedBy: ctx.user.id,
        category: category ?? item.category ?? offering.courseCategory,
        status: isPending ? REGISTRATION_STATUS.PENDING : REGISTRATION_STATUS.ACTIVE,
        effectiveFrom: isPending ? null : item.effectiveFrom ?? later(defaultStart(offering), earliest),
        exceptionReason: overridden || !category || clash ? exceptionReason : null,
      });
    }
    toCreate.push(...accepted);
  }

  const created = await registrations.createMany(client, toCreate);
  await audit.recordMany(client, ctx, {
    action: 'REGISTRATION_CREATED', entityType: 'course_registration', reason: exceptionReason,
  }, created.map(({ id, ...newValue }) => ({ entityId: id, newValue: { ...newValue, source } })));
  problems.sort((a, b) => a.index - b.index);
  return { created, problems };
}

module.exports = { register, eligibleCategory, defaultStart };
