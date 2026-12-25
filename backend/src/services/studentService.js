const { pool, withTransaction } = require('../config/db');
const { ROLES } = require('../models/constants');
const { batches } = require('../repositories/academicRepositories');
const students = require('../repositories/studentRepository');
const { scopeOf, ensureDepartment } = require('./accessService');
const audit = require('./auditService');
const { ensureReference } = require('./crudService');
const userService = require('./userService');
const { badRequest, conflict, forbidden, notFound } = require('../utils/errors');

const invalid = (field, message) => badRequest('VALIDATION_ERROR', message, [{ field, message }]);
const auditable = ({ rollNumber, batchId, currentSemesterNo, section }) => ({ rollNumber, batchId, currentSemesterNo, section });

const list = async (ctx, filters) => students.list(pool, ctx.user.instituteId, await scopeOf(ctx), filters);

async function get(ctx, id) {
  const student = await students.findById(pool, ctx.user.instituteId, id);
  if (!student) throw notFound('Student');
  ensureDepartment(await scopeOf(ctx), student.departmentId);
  return student;
}

/** The logged-in student's own profile. Every student endpoint starts here, never from a given id. */
async function ownProfile(ctx, client = pool) {
  const student = await students.findByUserId(client, ctx.user.id);
  if (!student) throw forbidden('NO_STUDENT_PROFILE', 'This account has no student profile.');
  return student;
}

async function verify(client, ctx, after, before) {
  const pattern = await students.rollNumberPattern(client, ctx.user.instituteId);
  if (pattern && !new RegExp(pattern).test(after.rollNumber)) throw invalid('rollNumber', 'Does not match the institute format');
  const batch = after.batchId === before?.batchId
    ? await batches.findById(client, ctx.user.instituteId, after.batchId)
    : await ensureReference(client, ctx, { repository: batches, label: 'batch' }, 'batchId', after.batchId);
  if (after.currentSemesterNo > batch.durationSemesters) {
    throw invalid('currentSemesterNo', `This programme has ${batch.durationSemesters} semesters`);
  }
}

async function ensureRollFree(client, ctx, rollNumber) {
  if ((await students.findByRollNumbers(client, ctx.user.instituteId, [rollNumber])).length) {
    throw conflict('ROLL_NUMBER_TAKEN', 'Another student has this roll number.', [{ field: 'rollNumber', message: 'Already in use' }]);
  }
}

/** Adds a student and their login inside the caller's transaction. */
async function createIn(client, ctx, input, { passwordHash, mustChangePassword }) {
  await verify(client, ctx, input);
  await ensureRollFree(client, ctx, input.rollNumber);
  const userId = await userService.createAccount(client, ctx, {
    email: input.email, fullName: input.fullName, roles: [ROLES.STUDENT], passwordHash, mustChangePassword,
  });
  const id = await students.create(client, ctx.user.instituteId, { ...input, userId });
  await audit.record(client, ctx, {
    action: 'STUDENT_CREATED', entityType: 'student', entityId: id, newValue: auditable({ section: null, ...input }),
  });
  return id;
}

async function create(ctx, input) {
  const { password, passwordHash } = await userService.newTemporaryPassword();
  return withTransaction(async (client) => {
    const id = await createIn(client, ctx, input, { passwordHash });
    return { student: await students.findById(client, ctx.user.instituteId, id), temporaryPassword: password };
  });
}

async function update(ctx, id, changes) {
  return withTransaction(async (client) => {
    const before = await students.findById(client, ctx.user.instituteId, id, { lock: true });
    if (!before) throw notFound('Student');
    const after = auditable({ ...before, ...changes });
    await verify(client, ctx, after, before);
    if (after.rollNumber !== before.rollNumber) await ensureRollFree(client, ctx, after.rollNumber);
    await userService.changeAccount(client, ctx, before.userId, changes);
    await students.update(client, id, after);
    await audit.record(client, ctx, {
      action: 'STUDENT_UPDATED', entityType: 'student', entityId: id, oldValue: auditable(before), newValue: after,
    });
    return students.findById(client, ctx.user.instituteId, id);
  });
}

/** Naming the current semester makes a repeated click harmless. */
async function promote(ctx, { batchId, fromSemesterNo }) {
  return withTransaction(async (client) => {
    const batch = await ensureReference(client, ctx, { repository: batches, label: 'batch' }, 'batchId', batchId);
    if (fromSemesterNo >= batch.durationSemesters) {
      throw invalid('fromSemesterNo', `Semester ${batch.durationSemesters} is the last one`);
    }
    const ids = await students.promote(client, batchId, fromSemesterNo);
    await audit.recordMany(client, ctx, { action: 'STUDENT_PROMOTED', entityType: 'student' }, ids.map((entityId) => ({
      entityId, oldValue: { currentSemesterNo: fromSemesterNo }, newValue: { currentSemesterNo: fromSemesterNo + 1 },
    })));
    return { moved: ids.length };
  });
}

module.exports = { list, get, ownProfile, createIn, create, update, promote };
