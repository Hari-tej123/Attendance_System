const c = require('../controllers/attendanceController');
const { requirePermission: can } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { PERMISSIONS: P } = require('../models/constants');
const v = require('../validators/attendance');
const { idParams } = require('../validators/common');

const byId = { params: idParams };

module.exports = function addAttendanceRoutes(router) {
  router.get('/attendance-policies', can(P.POLICIES_MANAGE), c.policies.list);
  router.post('/attendance-policies', can(P.POLICIES_MANAGE), validate({ body: v.policy.create }), c.policies.create);
  router.get('/attendance-policies/:id', can(P.POLICIES_MANAGE), validate(byId), c.policies.get);
  router.patch('/attendance-policies/:id', can(P.POLICIES_MANAGE), validate({ ...byId, body: v.policy.update }), c.policies.update);

  router.get('/faculty/me/classes', can(P.FACULTY_SELF), validate({ query: v.day }), c.day);
  router.get('/students/me/attendance', can(P.STUDENT_SELF), c.own);

  const sessions = '/attendance/sessions';
  router.get(sessions, can(P.ATTENDANCE_VIEW), validate({ query: v.list }), c.list);
  router.post(sessions, can(P.ATTENDANCE_MARK), validate({ body: v.create }), c.create);
  router.get(`${sessions}/:id`, can(P.ATTENDANCE_VIEW), validate(byId), c.get);
  router.get(`${sessions}/:id/roster`, can(P.ATTENDANCE_VIEW), validate(byId), c.roster);
  router.get(`${sessions}/:id/records`, can(P.ATTENDANCE_VIEW), validate(byId), c.records);
  router.post(`${sessions}/:id/records`, can(P.ATTENDANCE_MARK), validate({ ...byId, body: v.submit }), c.submit);
  router.post(`${sessions}/:id/missing-records`, can(P.ATTENDANCE_MARK), validate({ ...byId, body: v.addMissing }), c.addMissing);
  router.post(`${sessions}/:id/cancel`, can(P.ATTENDANCE_MARK), validate({ ...byId, body: v.reason }), c.cancel);
  router.post(`${sessions}/:id/lock`, can(P.ATTENDANCE_MARK), validate(byId), c.lock);
  router.post(`${sessions}/:id/unlock`, can(P.ATTENDANCE_UNLOCK), validate({ ...byId, body: v.reason }), c.unlock);
  router.patch('/attendance/records/:id', can(P.ATTENDANCE_MARK), validate({ ...byId, body: v.updateRecord }), c.updateRecord);
};
