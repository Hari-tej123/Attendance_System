const { pool, withTransaction } = require('../config/db');
const { externalCourses, semesters } = require('../repositories/academicRepositories');
const external = require('../repositories/externalRepository');
const students = require('../repositories/studentRepository');
const audit = require('./auditService');
const { ensureReference } = require('./crudService');
const studentService = require('./studentService');
const { badRequest, conflict, notFound } = require('../utils/errors');
const { today } = require('../utils/dates');

// Independent courses the institute does not run. They never create registrations or attendance.

const list = (ctx, filters) => external.list(pool, ctx.user.instituteId, filters);
const listOwn = async (ctx) => external.listForStudent(pool, (await studentService.ownProfile(ctx)).id);

async function enrol(ctx, { externalCourseId, rollNumber, semesterId }) {
  try {
    return await withTransaction(async (client) => {
      await ensureReference(client, ctx, { repository: externalCourses, label: 'external course' }, 'externalCourseId', externalCourseId);
      await ensureReference(client, ctx, { repository: semesters, label: 'semester' }, 'semesterId', semesterId);
      const [student] = await students.findByRollNumbers(client, ctx.user.instituteId, [rollNumber]);
      if (!student) throw badRequest('VALIDATION_ERROR', 'No student has this roll number.', [{ field: 'rollNumber', message: 'Not found' }]);
      const id = await external.create(client, { externalCourseId, studentId: student.id, semesterId, createdBy: ctx.user.id });
      await audit.record(client, ctx, {
        action: 'EXTERNAL_ENROLLED', entityType: 'external_enrollment', entityId: id,
        newValue: { externalCourseId, studentId: student.id, semesterId },
      });
      return external.findById(client, ctx.user.instituteId, id);
    });
  } catch (err) {
    if (err.code !== '23505') throw err;
    throw conflict('DUPLICATE', 'This student is already recorded for that course and semester.');
  }
}

async function finish(ctx, id, status, action, save) {
  return withTransaction(async (client) => {
    const before = await external.findById(client, ctx.user.instituteId, id);
    if (!before) throw notFound('Enrolment');
    if (before.status !== 'ENROLLED') throw conflict('ALREADY_FINISHED', 'This course is already completed or dropped.');
    await external.setStatus(client, id, status);
    const extra = save ? await save(client) : {};
    await audit.record(client, ctx, {
      action, entityType: 'external_enrollment', entityId: id, oldValue: { status: before.status }, newValue: { status, ...extra },
    });
    return external.findById(client, ctx.user.instituteId, id);
  });
}

const drop = (ctx, id) => finish(ctx, id, 'DROPPED', 'EXTERNAL_DROPPED');

function complete(ctx, id, completion) {
  if (completion.completedOn > today()) {
    throw badRequest('VALIDATION_ERROR', 'The completion date is in the future.', [{ field: 'completedOn', message: 'Choose today or earlier' }]);
  }
  return finish(ctx, id, 'COMPLETED', 'EXTERNAL_COMPLETED', async (client) => {
    await external.createCompletion(client, id, { ...completion, recordedBy: ctx.user.id });
    return completion;
  });
}

module.exports = { list, listOwn, enrol, drop, complete };
