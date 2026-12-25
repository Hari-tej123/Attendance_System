const express = require('express');
const addAcademicRoutes = require('./academicRoutes');
const addAttendanceRoutes = require('./attendanceRoutes');
const addRequestRoutes = require('./requestRoutes');
const addStatisticsRoutes = require('./statisticsRoutes');
const admin = require('../controllers/adminController');
const auth = require('../controllers/authController');
const departments = require('../controllers/departmentController');
const users = require('../controllers/userController');
const { authenticate, requirePermission } = require('../middleware/auth');
const { csrfProtection } = require('../middleware/csrf');
const { createLimiters } = require('../middleware/rateLimit');
const validate = require('../middleware/validate');
const { PERMISSIONS: P } = require('../models/constants');
const adminSchemas = require('../validators/admin');
const authSchemas = require('../validators/auth');
const { idParams } = require('../validators/common');

function authRoutes() {
  const router = express.Router();
  const limit = createLimiters();
  router.get('/csrf', auth.csrf);
  router.post('/login', limit.perIp, validate({ body: authSchemas.login }), limit.perAccount, auth.login);
  router.post('/refresh', auth.refresh);
  router.post('/logout', auth.logout);
  router.get('/me', authenticate({ allowPasswordChange: true }), auth.me);
  router.post('/change-password', authenticate({ allowPasswordChange: true }), limit.passwordChange,
    validate({ body: authSchemas.changePassword }), auth.changePassword);
  return router;
}

function userRoutes() {
  const router = express.Router();
  router.use(requirePermission(P.USERS_MANAGE));
  router.get('/', validate({ query: adminSchemas.listUsers }), users.list);
  router.post('/', validate({ body: adminSchemas.createUser }), users.create);
  router.get('/:id', validate({ params: idParams }), users.get);
  router.patch('/:id', validate({ params: idParams, body: adminSchemas.updateUser }), users.update);
  router.patch('/:id/status', validate({ params: idParams, body: adminSchemas.setStatus }), users.setStatus);
  router.put('/:id/roles', validate({ params: idParams, body: adminSchemas.setRoles }), users.setRoles);
  router.post('/:id/reset-password', validate({ params: idParams }), users.resetPassword);
  return router;
}

function departmentRoutes() {
  const router = express.Router();
  const manage = requirePermission(P.DEPARTMENTS_MANAGE);
  router.use(requirePermission(P.DEPARTMENTS_VIEW));
  router.get('/', validate({ query: adminSchemas.listDepartments }), departments.list);
  router.get('/:id', validate({ params: idParams }), departments.get);
  router.post('/', manage, validate({ body: adminSchemas.createDepartment }), departments.create);
  router.patch('/:id', manage, validate({ params: idParams, body: adminSchemas.updateDepartment }), departments.update);
  return router;
}

module.exports = function createApiRouter() {
  const router = express.Router();
  router.get('/health', admin.health);
  router.use(csrfProtection);
  router.use('/auth', authRoutes());

  router.use(authenticate()); // everything below needs a login
  router.use('/users', userRoutes());
  router.use('/departments', departmentRoutes());
  router.get('/roles', requirePermission(P.ROLES_MANAGE), admin.listRoles);
  router.patch('/roles/:id/permissions', requirePermission(P.ROLES_MANAGE),
    validate({ params: idParams, body: adminSchemas.setPermissions }), admin.setRolePermissions);
  router.get('/audit-logs', requirePermission(P.AUDIT_VIEW), validate({ query: adminSchemas.listAudit }), admin.listAudit);
  router.get('/audit-logs/actions', requirePermission(P.AUDIT_VIEW), admin.listAuditActions);
  // Before the academic routes, so /students/me/attendance is not read as a student id.
  addAttendanceRoutes(router);
  addRequestRoutes(router);
  addStatisticsRoutes(router);
  addAcademicRoutes(router);
  return router;
};
