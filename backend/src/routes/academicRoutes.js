const express = require('express');
const c = require('../controllers/academicController');
const { requirePermission: can } = require('../middleware/auth');
const { requiredFile: upload } = require('../middleware/upload');
const validate = require('../middleware/validate');
const { PERMISSIONS: P } = require('../models/constants');
const v = require('../validators/academic');
const { idParams } = require('../validators/common');

const byId = { params: idParams };

module.exports = function addAcademicRoutes(router) {
  /** GET list, GET one, POST and PATCH for one kind of record. */
  function crud(path, controller, schemas, view, manage) {
    router.get(path, can(view), validate({ query: schemas.list }), controller.list);
    router.post(path, can(manage), validate({ body: schemas.create }), controller.create);
    router.get(`${path}/:id`, can(view), validate(byId), controller.get);
    router.patch(`${path}/:id`, can(manage), validate({ ...byId, body: schemas.update }), controller.update);
  }

  // Student portal: before /students/:id, so "me" is never read as an id.
  const student = express.Router();
  student.use(can(P.STUDENT_SELF));
  student.get('/', c.studentSelf.profile);
  student.get('/courses', c.studentSelf.courses);
  student.get('/available-offerings', c.studentSelf.available);
  student.post('/registrations', validate({ body: v.registrations.self }), c.studentSelf.register);
  student.post('/registrations/:id/drop', validate(byId), c.studentSelf.drop);
  student.get('/timetable', validate({ query: v.timetables.personal }), c.studentSelf.timetable);
  student.get('/external-courses', c.studentSelf.external);
  router.use('/students/me', student);

  const faculty = express.Router();
  faculty.use(can(P.FACULTY_SELF));
  faculty.get('/courses', c.facultySelf.courses);
  faculty.get('/timetable', validate({ query: v.timetables.personal }), c.facultySelf.timetable);
  router.use('/faculty/me', faculty);

  crud('/programmes', c.programmes, v.programmes, P.ACADEMICS_VIEW, P.ACADEMICS_MANAGE);
  crud('/batches', c.batches, v.batches, P.ACADEMICS_VIEW, P.ACADEMICS_MANAGE);
  crud('/academic-years', c.academicYears, v.academicYears, P.ACADEMICS_VIEW, P.ACADEMICS_MANAGE);
  crud('/semesters', c.semesters, v.semesters, P.ACADEMICS_VIEW, P.ACADEMICS_MANAGE);
  crud('/classrooms', c.classrooms, v.classrooms, P.ACADEMICS_VIEW, P.ACADEMICS_MANAGE);
  crud('/class-types', c.classTypes, v.classTypes, P.ACADEMICS_VIEW, P.ACADEMICS_MANAGE);
  router.get('/semesters/:id/calendar', can(P.ACADEMICS_VIEW), validate(byId), c.calendar.list);
  router.post('/semesters/:id/calendar', can(P.ACADEMICS_MANAGE), validate({ ...byId, body: v.calendar.create }), c.calendar.create);
  router.patch('/calendar-events/:id', can(P.ACADEMICS_MANAGE), validate({ ...byId, body: v.calendar.update }), c.calendar.update);
  router.delete('/calendar-events/:id', can(P.ACADEMICS_MANAGE), validate(byId), c.calendar.remove);

  router.post('/students/import', can(P.STUDENTS_MANAGE), validate({ query: v.importQuery }), upload, c.imports.students);
  router.post('/students/promote', can(P.STUDENTS_MANAGE), validate({ body: v.promote }), c.students.promote);
  crud('/students', c.students, v.students, P.STUDENTS_VIEW, P.STUDENTS_MANAGE);
  router.post('/faculty/import', can(P.FACULTY_MANAGE), validate({ query: v.importQuery }), upload, c.imports.faculty);
  crud('/faculty', c.faculty, v.faculty, P.FACULTY_VIEW, P.FACULTY_MANAGE);
  router.get('/hod-assignments', can(P.FACULTY_MANAGE), c.hods.list);
  router.post('/hod-assignments', can(P.FACULTY_MANAGE), validate({ body: v.assignHod }), c.hods.assign);
  router.post('/hod-assignments/:id/end', can(P.FACULTY_MANAGE), validate(byId), c.hods.end);

  crud('/courses', c.courses, v.courses, P.COURSES_VIEW, P.COURSES_MANAGE);
  crud('/course-offerings', c.offerings, v.offerings, P.OFFERINGS_VIEW, P.COURSES_MANAGE);
  router.put('/course-offerings/:id/eligibility-rules', can(P.COURSES_MANAGE), validate({ ...byId, body: v.rules }), c.offerings.setRules);
  router.post('/course-offerings/:id/faculty', can(P.COURSES_MANAGE), validate({ ...byId, body: v.assignFaculty }), c.offerings.assignFaculty);
  router.post('/course-offerings/:id/faculty/:assignmentId/end', can(P.COURSES_MANAGE),
    validate({ params: v.params('id', 'assignmentId'), body: v.endAssignment }), c.offerings.endAssignment);

  router.get('/registrations', can(P.REGISTRATIONS_VIEW), validate({ query: v.registrations.list }), c.registrations.list);
  router.post('/registrations', can(P.REGISTRATIONS_MANAGE), validate({ body: v.registrations.create }), c.registrations.create);
  router.post('/registrations/import', can(P.REGISTRATIONS_MANAGE), validate({ query: v.registrationImportQuery }), upload, c.imports.registrations);
  router.post('/registrations/bulk', can(P.REGISTRATIONS_MANAGE), validate({ body: v.registrations.bulk }), c.registrations.bulk);
  router.post('/registrations/finalize', can(P.REGISTRATIONS_MANAGE), validate({ body: v.registrations.finalize }), c.registrations.finalize);
  router.patch('/registrations/:id', can(P.REGISTRATIONS_MANAGE), validate({ ...byId, body: v.registrations.update }), c.registrations.update);
  router.post('/registrations/:id/decision', can(P.REGISTRATIONS_DECIDE), validate({ ...byId, body: v.registrations.decision }), c.registrations.decide);
  router.post('/registrations/:id/withdraw', can(P.REGISTRATIONS_MANAGE), validate({ ...byId, body: v.registrations.withdraw }), c.registrations.withdraw);

  const slotParams = v.params('id', 'slotId');
  router.get('/timetables', can(P.TIMETABLE_VIEW), validate({ query: v.timetables.list }), c.timetables.list);
  router.post('/timetables', can(P.TIMETABLE_MANAGE), validate({ body: v.timetables.create }), c.timetables.create);
  router.get('/timetables/:id', can(P.TIMETABLE_VIEW), validate(byId), c.timetables.get);
  router.post('/timetables/:id/publish', can(P.TIMETABLE_MANAGE), validate(byId), c.timetables.publish);
  router.post('/timetables/:id/slots', can(P.TIMETABLE_MANAGE), validate({ ...byId, body: v.timetables.addSlot }), c.timetables.addSlot);
  router.patch('/timetables/:id/slots/:slotId', can(P.TIMETABLE_MANAGE), validate({ params: slotParams, body: v.timetables.updateSlot }), c.timetables.updateSlot);
  router.post('/timetables/:id/slots/:slotId/remove', can(P.TIMETABLE_MANAGE), validate({ params: slotParams, body: v.timetables.removeSlot }), c.timetables.removeSlot);

  crud('/external-courses', c.externalCourses, v.externalCourses, P.EXTERNAL_MANAGE, P.EXTERNAL_MANAGE);
  router.get('/external-enrolments', can(P.EXTERNAL_MANAGE), validate({ query: v.external.list }), c.external.list);
  router.post('/external-enrolments', can(P.EXTERNAL_MANAGE), validate({ body: v.external.enrol }), c.external.enrol);
  router.post('/external-enrolments/:id/drop', can(P.EXTERNAL_MANAGE), validate(byId), c.external.drop);
  router.post('/external-enrolments/:id/complete', can(P.EXTERNAL_MANAGE), validate({ ...byId, body: v.external.complete }), c.external.complete);
};
