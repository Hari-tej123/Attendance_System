const { pool, withTransaction } = require('../config/db');
const { ROLES } = require('../models/constants');
const auditLog = require('../repositories/auditRepository');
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

/**
 * How far demo data was loaded: 'none', 'people' (departments and staff only), 'partial' (the
 * academic step stopped half-way), 'academics' (everything but attendance), 'attendance'
 * (everything but correction requests) or 'complete'. Also returns the demo administrator's context.
 */
async function demoState(adminEmail) {
  const admin = await users.findCredentialsByEmail(pool, adminEmail);
  if (!admin) return { state: 'none' };
  const ctx = { user: { id: admin.id, instituteId: admin.instituteId, roles: [ROLES.ADMIN] } };
  const seen = await auditLog.listActions(pool, admin.instituteId);
  if (seen.includes('DEMO_REQUESTS_SEEDED')) return { state: 'complete', ctx };
  if (seen.includes('DEMO_ATTENDANCE_SEEDED')) return { state: 'attendance', ctx };
  if (seen.includes('DEMO_SEEDED')) return { state: 'academics', ctx };
  return { state: seen.includes('ACADEMIC_YEAR_CREATED') ? 'partial' : 'people', ctx };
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

module.exports = { createAdmin, seedDemo, demoState };
