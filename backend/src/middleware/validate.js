const { badRequest } = require('../utils/errors');

/** Validates body, query and params; services only ever see req.valid. */
module.exports = (schemas) => (req, res, next) => {
  req.valid = {};
  const details = [];
  for (const [part, schema] of Object.entries(schemas)) {
    const result = schema.safeParse(req[part] ?? {});
    if (result.success) req.valid[part] = result.data;
    else details.push(...result.error.issues.map((i) => ({ field: i.path.join('.') || part, message: i.message })));
  }
  if (details.length) throw badRequest('VALIDATION_ERROR', 'Please check the highlighted fields.', details);
  next();
};
