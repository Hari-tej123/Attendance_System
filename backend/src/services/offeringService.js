const { pool, withTransaction } = require('../config/db');
const { batches, courses, programmes, semesters } = require('../repositories/academicRepositories');
const departments = require('../repositories/departmentRepository');
const faculty = require('../repositories/facultyRepository');
const offerings = require('../repositories/offeringRepository');
const { scopeOf } = require('./accessService');
const audit = require('./auditService');
const { ensureReference } = require('./crudService');
const facultyService = require('./facultyService');
const { badRequest, conflict, notFound } = require('../utils/errors');
const { today } = require('../utils/dates');

const invalid = (field, message) => badRequest('VALIDATION_ERROR', message, [{ field, message }]);
const EDITABLE = ['batchId', 'section', 'capacity', 'registrationOpensAt', 'registrationClosesAt', 'requiresApproval',
  'deliveryMode', 'policyId', 'status'];
const pick = (o, fields = EDITABLE) => Object.fromEntries(fields.map((f) => [f, o[f] ?? null]));

const list = async (ctx, filters) => offerings.list(pool, ctx.user.instituteId, await scopeOf(ctx), filters);

/** An offering outside the user's scope is reported as missing, so ids reveal nothing. */
async function getVisible(ctx, id, client = pool) {
  const offering = await offerings.findById(client, ctx.user.instituteId, id, await scopeOf(ctx, client));
  if (!offering) throw notFound('Course offering');
  return offering;
}

async function get(ctx, id) {
  const offering = await getVisible(ctx, id);
  return { ...offering, rules: await offerings.listRules(pool, id), assignments: await offerings.listAssignments(pool, id) };
}

async function listAssigned(ctx) {
  const { id: facultyId } = await facultyService.ownProfile(ctx);
  const scope = { all: false, departmentIds: [], facultyId, today: today() };
  return (await offerings.list(pool, ctx.user.instituteId, scope, { page: 1, pageSize: 200 })).items;
}

async function lockOne(client, ctx, id) {
  const [offering] = await offerings.lockMany(client, ctx.user.instituteId, [id]);
  if (!offering) throw notFound('Course offering');
  return offering;
}

function ensureSemesterOpen(offering) {
  if (offering.semesterStatus === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
}

function verifyDates({ registrationOpensAt: opens, registrationClosesAt: closes }) {
  if (Boolean(opens) !== Boolean(closes)) throw invalid('registrationClosesAt', 'Set both registration dates or neither');
  if (opens && new Date(closes) <= new Date(opens)) throw invalid('registrationClosesAt', 'Registration must close after it opens');
}

async function verifyPolicy(client, ctx, policyId) {
  const policy = await offerings.findPolicy(client, ctx.user.instituteId, policyId);
  if (!policy?.isActive) throw invalid('policyId', 'Choose an active attendance policy');
  return policy.id;
}

async function save(fn) {
  try {
    return await withTransaction(fn);
  } catch (err) {
    if (err.code !== '23505') throw err;
    throw conflict('DUPLICATE', 'This course already has an offering for that batch and section.',
      [{ field: 'section', message: 'Already offered' }]);
  }
}

async function create(ctx, input) {
  return save(async (client) => {
    const course = await ensureReference(client, ctx, { repository: courses, label: 'course' }, 'courseId', input.courseId);
    const semester = await ensureReference(client, ctx, { repository: semesters, label: 'semester' }, 'semesterId', input.semesterId);
    if (semester.status === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
    const departmentId = input.departmentId ?? course.departmentId;
    await ensureReference(client, ctx, { repository: departments, label: 'department' }, 'departmentId', departmentId);
    if (input.batchId) await ensureReference(client, ctx, { repository: batches, label: 'batch' }, 'batchId', input.batchId);
    verifyDates(input);
    const policyId = await verifyPolicy(client, ctx, input.policyId);
    const id = await offerings.create(client, { ...input, departmentId, policyId });
    const created = await offerings.findById(client, ctx.user.instituteId, id);
    await audit.record(client, ctx, {
      action: 'OFFERING_CREATED', entityType: 'course_offering', entityId: id,
      newValue: pick(created, ['courseId', 'semesterId', 'departmentId', ...EDITABLE]),
    });
    return created;
  });
}

async function update(ctx, id, changes) {
  return save(async (client) => {
    const before = await lockOne(client, ctx, id);
    ensureSemesterOpen(before);
    const after = { ...pick(before), ...changes };
    const live = before.activeCount + before.pendingCount;
    if (after.capacity < live) throw conflict('CAPACITY_IN_USE', `${live} students already hold seats.`, [{ field: 'capacity', message: `At least ${live}` }]);
    if (after.status === 'CANCELLED' && live) {
      throw conflict('OFFERING_IN_USE', `Withdraw the ${live} registered students before cancelling this offering.`);
    }
    verifyDates(after);
    if (after.batchId && after.batchId !== before.batchId) {
      await ensureReference(client, ctx, { repository: batches, label: 'batch' }, 'batchId', after.batchId);
    }
    if (after.policyId !== before.policyId) await verifyPolicy(client, ctx, after.policyId);
    await offerings.update(client, id, after);
    await audit.record(client, ctx, {
      action: 'OFFERING_UPDATED', entityType: 'course_offering', entityId: id, oldValue: pick(before), newValue: pick(after),
    });
    return offerings.findById(client, ctx.user.instituteId, id);
  });
}

async function setRules(ctx, id, rules) {
  return withTransaction(async (client) => {
    ensureSemesterOpen(await lockOne(client, ctx, id));
    const before = await offerings.listRules(client, id);
    const references = { departmentId: [departments, 'department'], programmeId: [programmes, 'programme'], batchId: [batches, 'batch'] };
    for (const rule of rules) {
      for (const [field, [repository, label]] of Object.entries(references)) {
        if (rule[field]) await ensureReference(client, ctx, { repository, label }, 'rules', rule[field]);
      }
    }
    await offerings.replaceRules(client, id, rules);
    const after = await offerings.listRules(client, id);
    const fields = ['category', 'departmentId', 'programmeId', 'batchId', 'semesterNo', 'section'];
    await audit.record(client, ctx, {
      action: 'ELIGIBILITY_CHANGED', entityType: 'course_offering', entityId: id,
      oldValue: before.map((r) => pick(r, fields)), newValue: after.map((r) => pick(r, fields)),
    });
    return after;
  });
}

async function assignFaculty(ctx, id, { facultyId, startDate, endDate }) {
  return withTransaction(async (client) => {
    const offering = await lockOne(client, ctx, id);
    ensureSemesterOpen(offering);
    await ensureReference(client, ctx, { repository: faculty, label: 'faculty member' }, 'facultyId', facultyId);
    const start = startDate ?? offering.semesterStart;
    if (start < offering.semesterStart || start > offering.semesterEnd) throw invalid('startDate', 'Choose a date in the semester');
    if (endDate && endDate <= start) throw invalid('endDate', 'The end must be after the start');
    const assignment = { offeringId: id, facultyId, startDate: start, endDate, assignedBy: ctx.user.id };
    let assignmentId;
    try {
      assignmentId = await offerings.createAssignment(client, assignment);
    } catch (err) {
      if (err.code !== '23P01') throw err;
      throw conflict('ALREADY_ASSIGNED', 'This faculty member is already assigned on those dates.');
    }
    await audit.record(client, ctx, {
      action: 'FACULTY_ASSIGNED', entityType: 'course_offering', entityId: id,
      newValue: { assignmentId, facultyId, startDate: start, endDate: endDate ?? null },
    });
    return offerings.listAssignments(client, id);
  });
}

/** endDate is the first day without access. An assignment that had not begun ends on its first day. */
async function endAssignment(ctx, id, assignmentId, { endDate = today() }) {
  return withTransaction(async (client) => {
    ensureSemesterOpen(await lockOne(client, ctx, id));
    const current = (await offerings.listAssignments(client, id)).find((a) => a.id === assignmentId);
    if (!current) throw notFound('Assignment');
    if (current.endDate && current.endDate <= endDate) throw conflict('ALREADY_ENDED', `This assignment already ends on ${current.endDate}.`);
    const end = endDate > current.startDate ? endDate : current.startDate;
    await offerings.setAssignmentEnd(client, assignmentId, end);
    await audit.record(client, ctx, {
      action: 'FACULTY_ASSIGNMENT_ENDED', entityType: 'course_offering', entityId: id,
      oldValue: { assignmentId, facultyId: current.facultyId, endDate: current.endDate },
      newValue: { assignmentId, facultyId: current.facultyId, endDate: end },
    });
    return offerings.listAssignments(client, id);
  });
}

module.exports = {
  list, get, getVisible, listAssigned, lockOne, ensureSemesterOpen, create, update, setRules, assignFaculty, endAssignment,
};
