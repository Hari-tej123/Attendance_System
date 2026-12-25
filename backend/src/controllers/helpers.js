const contextOf = require('../utils/context');
const { ok, pageMeta } = require('../utils/respond');

/** Calls a service with (ctx, req.valid) and sends what it returns. */
const send = (fn, status = 200) => async (req, res) => ok(res, await fn(contextOf(req), req.valid ?? {}, req), { status });

/** The same for a service that returns { items, total }. */
const sendPage = (fn) => async (req, res) => {
  const { items, total } = await fn(contextOf(req), req.valid.query);
  ok(res, items, { meta: pageMeta(req.valid.query, total) });
};

const crudController = (service) => ({
  list: sendPage(service.list),
  get: send((ctx, { params }) => service.get(ctx, params.id)),
  create: send((ctx, { body }) => service.create(ctx, body), 201),
  update: send((ctx, { params, body }) => service.update(ctx, params.id, body)),
});

module.exports = { send, sendPage, crudController };
