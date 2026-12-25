const c = require('../controllers/requestController');
const { requirePermission: can } = require('../middleware/auth');
const { optionalFile } = require('../middleware/upload');
const validate = require('../middleware/validate');
const { PERMISSIONS: P } = require('../models/constants');
const { idParams } = require('../validators/common');
const v = require('../validators/requests');

const byId = { params: idParams };

/** Correction requests, notifications, reports and QR codes. */
module.exports = function addRequestRoutes(router) {
  const own = '/students/me/attendance-requests';
  const self = can(P.STUDENT_SELF);
  router.get(own, self, validate({ query: v.listOwn }), c.own.list);
  router.post(own, self, optionalFile, validate({ body: v.create }), c.own.create);
  router.get(`${own}/:id`, self, validate(byId), c.own.get);
  router.get(`${own}/:id/document`, self, validate(byId), c.own.document);
  router.post(`${own}/:id/cancel`, self, validate(byId), c.own.cancel);
  router.post(`${own}/:id/escalate`, self, validate({ ...byId, body: v.note }), c.own.escalate);

  const requests = '/attendance-requests';
  const review = can(P.REQUESTS_REVIEW);
  router.get(requests, review, validate({ query: v.list }), c.staff.list);
  router.get(`${requests}/:id`, review, validate(byId), c.staff.get);
  router.get(`${requests}/:id/document`, review, validate(byId), c.staff.document);
  router.patch(`${requests}/:id/review`, review, validate({ ...byId, body: v.review }), c.staff.review);
  router.post(`${requests}/:id/escalate`, review, validate({ ...byId, body: v.note }), c.staff.escalate);

  // Everyone has their own notifications, so a login is enough.
  router.get('/notifications', validate({ query: v.notifications }), c.notifications.list);
  router.get('/notifications/unread-count', c.notifications.unread);
  router.post('/notifications/read-all', c.notifications.readAll);
  router.post('/notifications/:id/read', validate(byId), c.notifications.read);

  const reports = can(P.REPORTS_VIEW);
  router.get('/students/me/report', self, validate({ query: v.reports.own }), c.report('student'));
  router.get('/reports/student', reports, validate({ query: v.reports.student }), c.report('student'));
  router.get('/reports/course', reports, validate({ query: v.reports.course }), c.report('course'));
  router.get('/reports/department', reports, validate({ query: v.reports.department }), c.report('department'));
  router.get('/reports/defaulters', reports, validate({ query: v.reports.defaulters }), c.report('defaulters'));
  router.get('/reports/attendance-trends', reports, validate({ query: v.reports.trends }), c.report('trends'));

  const code = '/attendance/sessions/:id/qr';
  router.post(code, can(P.ATTENDANCE_MARK), validate(byId), c.qr.create);
  router.delete(code, can(P.ATTENDANCE_MARK), validate(byId), c.qr.stop);
  router.get(`${code}/claims`, can(P.ATTENDANCE_MARK), validate(byId), c.qr.claims);
  router.post('/attendance/qr-claims', self, validate({ body: v.claim }), c.qr.claim);
};
