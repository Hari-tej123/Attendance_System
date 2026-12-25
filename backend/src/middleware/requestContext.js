const crypto = require('node:crypto');
const logger = require('../config/logger');

/** Gives each request an id and logs its outcome. Bodies, queries and headers are never logged. */
module.exports = function requestContext(req, res, next) {
  req.id = crypto.randomUUID();
  res.set('X-Request-Id', req.id);
  const started = process.hrtime.bigint();
  const { method, path } = req;
  res.on('finish', () => {
    if (!path.startsWith('/api/')) return;
    logger.info({
      requestId: req.id, method, path, status: res.statusCode, userId: req.user?.id,
      ms: Math.round(Number(process.hrtime.bigint() - started) / 1e6),
    }, 'request');
  });
  next();
};
