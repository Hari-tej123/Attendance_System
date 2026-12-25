const c = require('../controllers/statisticsController');
const { requirePermission: can } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { PERMISSIONS: P } = require('../models/constants');
const { idParams } = require('../validators/common');
const v = require('../validators/statistics');

const byId = { params: idParams };

module.exports = function addStatisticsRoutes(router) {
  // Before /students/:id, so "me" is never read as an id.
  const self = '/students/me';
  router.get(`${self}/dashboard`, can(P.STUDENT_SELF), validate({ query: v.semester }), c.studentOverview);
  router.get(`${self}/attendance/history`, can(P.STUDENT_SELF), validate({ query: v.history }), c.own.history);
  router.get(`${self}/attendance/calendar`, can(P.STUDENT_SELF), validate({ query: v.month }), c.own.month);
  router.get(`${self}/attendance/:offeringId`, can(P.STUDENT_SELF), validate({ params: v.ownCourse }), c.own.course);

  router.get(`${self}/attendance/:offeringId/prediction`, can(P.STUDENT_SELF), validate({ params: v.ownCourse, query: v.target }), c.prediction);

  const student = '/students/:id/attendance';
  router.get(student, can(P.ATTENDANCE_VIEW), validate(byId), c.student.courses);
  router.get(`${student}/history`, can(P.ATTENDANCE_VIEW), validate({ ...byId, query: v.history }), c.student.history);
  router.get(`${student}/calendar`, can(P.ATTENDANCE_VIEW), validate({ ...byId, query: v.month }), c.student.month);
  router.get(`${student}/:offeringId`, can(P.ATTENDANCE_VIEW), validate({ params: v.studentCourse }), c.student.course);

  router.get('/faculty/me/dashboard', can(P.FACULTY_SELF), validate({ query: v.semester }), c.faculty);
  router.get('/course-offerings/:id/statistics', can(P.ATTENDANCE_VIEW), validate(byId), c.course);
  router.get('/course-offerings/:id/students', can(P.ATTENDANCE_VIEW), validate({ ...byId, query: v.courseStudents }), c.courseStudents);
  router.get('/attendance/unsubmitted', can(P.ATTENDANCE_VIEW), validate({ query: v.unsubmitted }), c.unsubmitted);

  const monitor = can(P.DEPARTMENTS_MONITOR);
  router.get('/hod/dashboard', monitor, validate({ query: v.department }), c.department.overview);
  router.get('/hod/courses', monitor, validate({ query: v.departmentList }), c.department.courses);
  router.get('/hod/attendance', monitor, validate({ query: v.departmentStudents }), c.department.students);
  router.get('/hod/defaulters', monitor, validate({ query: v.departmentList }), c.department.defaulters);
  router.get('/hod/faculty-reports', monitor, validate({ query: v.departmentList }), c.department.faculty);
  router.get('/admin/dashboard', can(P.INSTITUTE_MONITOR), validate({ query: v.semester }), c.institute);
};
