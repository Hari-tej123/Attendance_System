const { z, id, text, email, isoDate, flag, paging, patchOf } = require('./common');
const { ROLES, USER_STATUS } = require('../models/constants');

const roles = z.array(z.enum(ROLES)).min(1, 'Choose at least one role')
  .transform((list) => [...new Set(list)]);
const department = { code: text(20).toUpperCase(), name: text(200) };

module.exports = {
  createDepartment: z.strictObject(department),
  updateDepartment: patchOf({ ...department, isActive: z.boolean() }),
  listDepartments: z.strictObject({ ...paging, active: flag.optional() }),

  createUser: z.strictObject({ email, fullName: text(200), roles }),
  updateUser: patchOf({ email, fullName: text(200) }),
  setStatus: z.strictObject({ status: z.enum(USER_STATUS) }),
  setRoles: z.strictObject({ roles }),
  listUsers: z.strictObject({
    ...paging,
    q: z.string().trim().max(100).optional(),
    role: z.enum(ROLES).optional(),
    status: z.enum(USER_STATUS).optional(),
  }),

  setPermissions: z.strictObject({ permissions: z.array(z.string().max(100)).max(200) }),

  listAudit: z.strictObject({
    ...paging,
    action: z.string().trim().max(60).optional(),
    entityType: z.string().trim().max(40).optional(),
    entityId: id.optional(),
    actorId: id.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
  }),
};
