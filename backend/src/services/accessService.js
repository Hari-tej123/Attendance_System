const { pool } = require('../config/db');
const { ROLES } = require('../models/constants');
const faculty = require('../repositories/facultyRepository');
const hodAssignments = require('../repositories/hodAssignmentRepository');
const { forbidden } = require('../utils/errors');
const { today } = require('../utils/dates');

/**
 * What the user may see, by role AND ownership. Repositories turn this into SQL conditions.
 *   all            administrators: the whole institute
 *   departmentIds  departments the user is HOD of today
 *   facultyId      the user's faculty profile, for assigned offerings
 */
async function scopeOf(ctx, client = pool) {
  const { roles, id } = ctx.user;
  const date = today();
  return {
    today: date,
    all: roles.includes(ROLES.ADMIN),
    departmentIds: roles.includes(ROLES.HOD) ? await hodAssignments.currentDepartmentIds(client, id, date) : [],
    facultyId: roles.includes(ROLES.FACULTY) ? (await faculty.findByUserId(client, id))?.id ?? null : null,
  };
}

/** Throws unless the user is an administrator or the current HOD of the department. */
function ensureDepartment(scope, departmentId) {
  if (!scope.all && !scope.departmentIds.includes(departmentId)) throw forbidden();
}

module.exports = { scopeOf, ensureDepartment };
