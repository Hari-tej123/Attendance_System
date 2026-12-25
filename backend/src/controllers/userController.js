const userService = require('../services/userService');
const contextOf = require('../utils/context');
const { ok, pageMeta } = require('../utils/respond');

const present = ({ id, email, fullName, status, roles, mustChangePassword, lastLoginAt, createdAt }) =>
  ({ id, email, fullName, status, roles, mustChangePassword, lastLoginAt, createdAt });

module.exports = {
  async list(req, res) {
    const { items, total } = await userService.list(contextOf(req), req.valid.query);
    ok(res, items.map(present), { meta: pageMeta(req.valid.query, total) });
  },
  get: async (req, res) => ok(res, present(await userService.get(contextOf(req), req.valid.params.id))),
  async create(req, res) {
    const { user, temporaryPassword } = await userService.create(contextOf(req), req.valid.body);
    ok(res, { user: present(user), temporaryPassword }, { status: 201 });
  },
  update: async (req, res) =>
    ok(res, present(await userService.update(contextOf(req), req.valid.params.id, req.valid.body))),
  setStatus: async (req, res) =>
    ok(res, present(await userService.setStatus(contextOf(req), req.valid.params.id, req.valid.body.status))),
  setRoles: async (req, res) =>
    ok(res, present(await userService.setRoles(contextOf(req), req.valid.params.id, req.valid.body.roles))),
  resetPassword: async (req, res) =>
    ok(res, await userService.resetPassword(contextOf(req), req.valid.params.id)),
};
