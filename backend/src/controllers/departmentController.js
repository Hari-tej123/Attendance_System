const departmentService = require('../services/departmentService');
const contextOf = require('../utils/context');
const { ok, pageMeta } = require('../utils/respond');

module.exports = {
  async list(req, res) {
    const { items, total } = await departmentService.list(contextOf(req), req.valid.query);
    ok(res, items, { meta: pageMeta(req.valid.query, total) });
  },
  get: async (req, res) => ok(res, await departmentService.get(contextOf(req), req.valid.params.id)),
  create: async (req, res) =>
    ok(res, await departmentService.create(contextOf(req), req.valid.body), { status: 201 }),
  update: async (req, res) =>
    ok(res, await departmentService.update(contextOf(req), req.valid.params.id, req.valid.body)),
};
