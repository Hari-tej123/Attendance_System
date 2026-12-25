const auditService = require('../services/auditService');
const healthService = require('../services/healthService');
const roleService = require('../services/roleService');
const contextOf = require('../utils/context');
const { ok, fail, pageMeta } = require('../utils/respond');

module.exports = {
  async health(req, res) {
    if (await healthService.isHealthy()) return ok(res, { status: 'ok' });
    return fail(res, 503, 'DATABASE_UNAVAILABLE', 'The database is not available.');
  },
  async listAudit(req, res) {
    const { items, total } = await auditService.list(contextOf(req), req.valid.query);
    ok(res, items, { meta: pageMeta(req.valid.query, total) });
  },
  listAuditActions: async (req, res) => ok(res, await auditService.listActions(contextOf(req))),
  listRoles: async (req, res) => ok(res, await roleService.list()),
  setRolePermissions: async (req, res) =>
    ok(res, await roleService.setPermissions(contextOf(req), req.valid.params.id, req.valid.body.permissions)),
};
