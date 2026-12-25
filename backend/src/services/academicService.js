const { withTransaction } = require('../config/db');
const departments = require('../repositories/departmentRepository');
const repositories = require('../repositories/academicRepositories');
const audit = require('./auditService');
const createCrudService = require('./crudService');
const { badRequest, conflict, notFound } = require('../utils/errors');

const invalid = (field, message) => badRequest('VALIDATION_ERROR', message, [{ field, message }]);
const department = { repository: departments, label: 'department' };

function ensureDateOrder(after) {
  if (after.endDate <= after.startDate) throw invalid('endDate', 'The end must be after the start');
}

const programmes = createCrudService({
  repository: repositories.programmes, entity: 'programme', label: 'Programme',
  references: { departmentId: department },
  duplicate: { field: 'code', message: 'This department already has a programme with that code.' },
});

const batches = createCrudService({
  repository: repositories.batches, entity: 'batch', label: 'Batch',
  references: { programmeId: { repository: repositories.programmes, label: 'programme' } },
  duplicate: { field: 'admissionYear', message: 'This programme already has a batch for that year.' },
});

const academicYears = createCrudService({
  repository: repositories.academicYears, entity: 'academic_year', label: 'Academic year',
  duplicate: { field: 'name', message: 'This academic year already exists.' },
  async check(client, ctx, after) { ensureDateOrder(after); },
});

const semesters = createCrudService({
  repository: repositories.semesters, entity: 'semester', label: 'Semester',
  references: { academicYearId: { repository: repositories.academicYears, label: 'academic year' } },
  duplicate: { field: 'term', message: 'This academic year already has that semester.' },
  async check(client, ctx, after, before) {
    ensureDateOrder(after);
    const year = await repositories.academicYears.findById(client, ctx.user.instituteId, after.academicYearId);
    if (after.startDate < year.startDate || after.endDate > year.endDate) {
      throw invalid('startDate', `Dates must be within ${year.name} (${year.startDate} to ${year.endDate})`);
    }
    const { registrationOpensAt: opens, registrationClosesAt: closes } = after;
    if (Boolean(opens) !== Boolean(closes)) throw invalid('registrationClosesAt', 'Set both registration dates or neither');
    if (opens && new Date(closes) <= new Date(opens)) throw invalid('registrationClosesAt', 'Registration must close after it opens');
    // Existing registrations start on the old date, so earlier classes would miss those students.
    if (before && after.startDate < before.startDate && await repositories.semesters.hasRegistrations(client, before.id)) {
      throw conflict('REGISTRATIONS_EXIST', 'The semester cannot start earlier once students are registered.');
    }
    if (before && await repositories.semesters.hasSessionsOutside(client, before.id, after.startDate, after.endDate)) {
      throw conflict('CLASSES_EXIST', 'Classes are already recorded outside these dates.');
    }
  },
});

const calendar = createCrudService({
  repository: repositories.calendar, entity: 'calendar_event', label: 'Calendar entry',
  references: { semesterId: { repository: repositories.semesters, label: 'semester' } },
  async check(client, ctx, after) {
    if (after.endDate < after.startDate) throw invalid('endDate', 'The end cannot be before the start');
    const semester = await repositories.semesters.findById(client, ctx.user.instituteId, after.semesterId);
    if (after.startDate < semester.startDate || after.endDate > semester.endDate) {
      throw invalid('startDate', `Dates must be within the semester (${semester.startDate} to ${semester.endDate})`);
    }
    if (after.followsWeekday && after.eventType !== 'WORKING_DAY') {
      throw invalid('followsWeekday', 'Only an extra working day can follow another weekday');
    }
  },
});
calendar.remove = (ctx, id) => withTransaction(async (client) => {
  const before = await repositories.calendar.findById(client, ctx.user.instituteId, id, { lock: true });
  if (!before) throw notFound('Calendar entry');
  await repositories.calendar.remove(client, id);
  const { eventType, title, startDate, endDate } = before;
  await audit.record(client, ctx, {
    action: 'CALENDAR_EVENT_REMOVED', entityType: 'calendar_event', entityId: id, oldValue: { eventType, title, startDate, endDate },
  });
});

const classrooms = createCrudService({
  repository: repositories.classrooms, entity: 'classroom', label: 'Classroom',
  duplicate: { field: 'code', message: 'A classroom with this code already exists.' },
});

const classTypes = createCrudService({
  repository: repositories.classTypes, entity: 'class_type', label: 'Class type',
  duplicate: { field: 'code', message: 'A class type with this code already exists.' },
});

const courses = createCrudService({
  repository: repositories.courses, entity: 'course', label: 'Course',
  references: { departmentId: department },
  duplicate: { field: 'code', message: 'A course with this code already exists.' },
});

const externalCourses = createCrudService({
  repository: repositories.externalCourses, entity: 'external_course', label: 'External course',
  duplicate: { field: 'code', message: 'This provider already has a course with that code.' },
});

module.exports = {
  programmes, batches, academicYears, semesters, calendar, classrooms, classTypes, courses, externalCourses,
};
