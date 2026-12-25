const ROLES = Object.freeze({ STUDENT: 'STUDENT', FACULTY: 'FACULTY', HOD: 'HOD', ADMIN: 'ADMIN' });
const USER_STATUS = Object.freeze({ ACTIVE: 'ACTIVE', INACTIVE: 'INACTIVE' });

const PERMISSIONS = Object.freeze({
  DEPARTMENTS_VIEW: 'departments.view',
  DEPARTMENTS_MANAGE: 'departments.manage',
  USERS_MANAGE: 'users.manage',
  ROLES_MANAGE: 'roles.manage',
  AUDIT_VIEW: 'audit.view',
});

// Administrators always keep these, so the institute can never lock itself out.
const ADMIN_REQUIRED_PERMISSIONS = Object.freeze([PERMISSIONS.USERS_MANAGE, PERMISSIONS.ROLES_MANAGE]);

module.exports = { ROLES, USER_STATUS, PERMISSIONS, ADMIN_REQUIRED_PERMISSIONS };
