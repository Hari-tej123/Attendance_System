const { withTransaction } = require('../config/db');
const { ROLES } = require('../models/constants');
const departments = require('../repositories/departmentRepository');
const faculty = require('../repositories/facultyRepository');
const hodAssignments = require('../repositories/hodAssignmentRepository');
const institutes = require('../repositories/instituteRepository');
const users = require('../repositories/userRepository');
const audit = require('./auditService');
const passwords = require('./passwordService');
const { conflict } = require('../utils/errors');
const { temporaryPassword } = require('../utils/tokens');

/** For the command line: creates an administrator without needing one to exist already. */
async function createAdmin({ email, fullName }) {
  const password = temporaryPassword();
  const passwordHash = await passwords.hash(password);
  await withTransaction(async (client) => {
    if (await users.emailExists(client, email)) throw conflict('EMAIL_TAKEN', 'This email address is already used.');
    const { id: instituteId } = await institutes.findOnly(client);
    const id = await users.create(client, { instituteId, email, fullName, passwordHash, mustChangePassword: true });
    await users.replaceRoles(client, id, [ROLES.ADMIN], null);
    await audit.record(client, {}, {
      action: 'USER_CREATED', entityType: 'user', entityId: id, instituteId,
      newValue: { email, fullName, roles: [ROLES.ADMIN], createdBy: 'command line' },
    });
  });
  return password;
}

/** Loads the demo people and departments. Returns false if they are already there. */
async function seedDemo({ password, admin, departmentList, facultyList }) {
  const passwordHash = await passwords.hash(password);
  return withTransaction(async (client) => {
    if (await users.emailExists(client, admin.email)) return false;
    const { id: instituteId } = await institutes.findOnly(client);
    const addUser = async ({ email, fullName, mustChangePassword = false }, roles, grantedBy) => {
      const id = await users.create(client, { instituteId, email, fullName, passwordHash, mustChangePassword });
      await users.replaceRoles(client, id, roles, grantedBy);
      return id;
    };
    const adminId = await addUser(admin, [ROLES.ADMIN], null);
    const departmentIds = {};
    for (const department of departmentList) {
      departmentIds[department.code] = (await departments.create(client, instituteId, department)).id;
    }
    for (const person of facultyList) {
      const departmentId = departmentIds[person.department];
      const roles = person.isHod ? [ROLES.FACULTY, ROLES.HOD] : [ROLES.FACULTY];
      const userId = await addUser(person, roles, adminId);
      const facultyId = await faculty.create(client, {
        userId, instituteId, facultyCode: person.code, departmentId, designation: person.designation,
      });
      if (person.isHod) {
        await hodAssignments.create(client, { departmentId, facultyId, startDate: '2026-07-01', assignedBy: adminId });
      }
    }
    return true;
  });
}

module.exports = { createAdmin, seedDemo };
