const { pool, withTransaction } = require('../config/db');
const { ROLES } = require('../models/constants');
const departments = require('../repositories/departmentRepository');
const faculty = require('../repositories/facultyRepository');
const hodAssignments = require('../repositories/hodAssignmentRepository');
const users = require('../repositories/userRepository');
const { scopeOf, ensureDepartment } = require('./accessService');
const audit = require('./auditService');
const { ensureReference } = require('./crudService');
const userService = require('./userService');
const { badRequest, conflict, forbidden, notFound } = require('../utils/errors');
const { today } = require('../utils/dates');

const auditable = ({ facultyCode, departmentId, designation }) => ({ facultyCode, departmentId, designation });
const department = { repository: departments, label: 'department' };

const list = async (ctx, filters) => faculty.list(pool, ctx.user.instituteId, await scopeOf(ctx), filters);

async function get(ctx, id) {
  const person = await faculty.findById(pool, ctx.user.instituteId, id);
  if (!person) throw notFound('Faculty member');
  ensureDepartment(await scopeOf(ctx), person.departmentId);
  return person;
}

async function ownProfile(ctx, client = pool) {
  const person = await faculty.findByUserId(client, ctx.user.id);
  if (!person) throw forbidden('NO_FACULTY_PROFILE', 'This account has no faculty profile.');
  return person;
}

async function ensureCodeFree(client, ctx, code) {
  if ((await faculty.existingCodes(client, ctx.user.instituteId, [code])).length) {
    throw conflict('FACULTY_CODE_TAKEN', 'Another faculty member has this ID.', [{ field: 'facultyCode', message: 'Already in use' }]);
  }
}

async function addProfile(client, ctx, userId, input) {
  await ensureReference(client, ctx, department, 'departmentId', input.departmentId);
  await ensureCodeFree(client, ctx, input.facultyCode);
  const id = await faculty.create(client, { ...input, userId, instituteId: ctx.user.instituteId });
  await audit.record(client, ctx, {
    action: 'FACULTY_CREATED', entityType: 'faculty', entityId: id, newValue: auditable(input),
  });
  return id;
}

/** Adds a faculty member and their login inside the caller's transaction. */
async function createIn(client, ctx, input, { passwordHash, mustChangePassword }) {
  const userId = await userService.createAccount(client, ctx, {
    email: input.email, fullName: input.fullName, roles: [ROLES.FACULTY], passwordHash, mustChangePassword,
  });
  return addProfile(client, ctx, userId, input);
}

/** With linkExisting, someone who already has a login (such as an administrator) also becomes faculty. */
async function create(ctx, { linkExisting, ...input }) {
  const { password, passwordHash } = await userService.newTemporaryPassword();
  return withTransaction(async (client) => {
    if (!linkExisting) {
      const id = await createIn(client, ctx, input, { passwordHash });
      return { faculty: await faculty.findById(client, ctx.user.instituteId, id), temporaryPassword: password };
    }
    const account = await users.findCredentialsByEmail(client, input.email);
    const profiles = account && await users.findProfiles(client, account.id);
    if (!account || account.instituteId !== ctx.user.instituteId || profiles.isStudent || profiles.isFaculty) {
      throw badRequest('VALIDATION_ERROR', 'No staff account without a faculty profile has this email address.',
        [{ field: 'email', message: 'Not an account that can be linked' }]);
    }
    const id = await addProfile(client, ctx, account.id, input);
    await userService.setRole(client, ctx, account.id, ROLES.FACULTY, true);
    return { faculty: await faculty.findById(client, ctx.user.instituteId, id), temporaryPassword: null };
  });
}

async function update(ctx, id, changes) {
  return withTransaction(async (client) => {
    const before = await faculty.findById(client, ctx.user.instituteId, id, { lock: true });
    if (!before) throw notFound('Faculty member');
    const after = auditable({ ...before, ...changes });
    if (after.departmentId !== before.departmentId) await ensureReference(client, ctx, department, 'departmentId', after.departmentId);
    if (after.facultyCode !== before.facultyCode) await ensureCodeFree(client, ctx, after.facultyCode);
    await userService.changeAccount(client, ctx, before.userId, changes);
    await faculty.update(client, id, after);
    await audit.record(client, ctx, {
      action: 'FACULTY_UPDATED', entityType: 'faculty', entityId: id, oldValue: auditable(before), newValue: after,
    });
    return faculty.findById(client, ctx.user.instituteId, id);
  });
}

const listHods = (ctx) => hodAssignments.list(pool, ctx.user.instituteId);

async function endAssignment(client, ctx, current, endDate) {
  await hodAssignments.end(client, current.id, endDate);
  await audit.record(client, ctx, {
    action: 'HOD_ASSIGNMENT_ENDED', entityType: 'hod_assignment', entityId: current.id,
    oldValue: { endDate: null }, newValue: { endDate, departmentId: current.departmentId, facultyId: current.facultyId },
  });
  if (endDate <= today() && !(await hodAssignments.hasOtherOpen(client, current.facultyId, current.id, today()))) {
    await userService.setRole(client, ctx, current.userId, ROLES.HOD, false);
  }
}

/** Replaces the department's current HOD from the start date. */
async function assignHod(ctx, { departmentId, facultyId, startDate = today() }) {
  return withTransaction(async (client) => {
    await departments.findById(client, ctx.user.instituteId, departmentId, { lock: true });
    await ensureReference(client, ctx, department, 'departmentId', departmentId);
    const person = await ensureReference(client, ctx, { repository: faculty, label: 'faculty member' }, 'facultyId', facultyId);
    const current = await hodAssignments.findOpen(client, departmentId);
    if (current?.facultyId === facultyId) throw conflict('ALREADY_HOD', `${person.fullName} is already the HOD.`);
    if (current && startDate < current.startDate) {
      throw badRequest('VALIDATION_ERROR', `The current HOD started on ${current.startDate}.`,
        [{ field: 'startDate', message: `Choose ${current.startDate} or later` }]);
    }
    if (current) await endAssignment(client, ctx, current, startDate);
    const id = await hodAssignments.create(client, { departmentId, facultyId, startDate, assignedBy: ctx.user.id });
    await userService.setRole(client, ctx, person.userId, ROLES.HOD, true);
    await audit.record(client, ctx, {
      action: 'HOD_ASSIGNED', entityType: 'hod_assignment', entityId: id, newValue: { departmentId, facultyId, startDate },
    });
    return hodAssignments.findById(client, ctx.user.instituteId, id);
  });
}

async function endHod(ctx, id) {
  return withTransaction(async (client) => {
    const current = await hodAssignments.findById(client, ctx.user.instituteId, id);
    if (!current) throw notFound('HOD assignment');
    if (current.endDate && current.endDate <= today()) throw conflict('ALREADY_ENDED', 'This assignment has already ended.');
    const date = today() > current.startDate ? today() : current.startDate;
    await endAssignment(client, ctx, current, date);
    if (date > today()) await userService.setRole(client, ctx, current.userId, ROLES.HOD, false);
    return hodAssignments.findById(client, ctx.user.instituteId, id);
  });
}

module.exports = { list, get, ownProfile, createIn, create, update, listHods, assignHod, endHod };
