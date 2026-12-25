const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const config = require('../config');
const { fail } = require('../utils/respond');

const base = {
  windowMs: 15 * 60_000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res) => fail(res, 429, 'TOO_MANY_ATTEMPTS', 'Too many attempts. Try again in 15 minutes.'),
};

// Built per app instance, so each has its own counters.
const createLimiters = () => ({
  // A campus shares a few public addresses, so the limit per address is high.
  perIp: rateLimit({ ...base, limit: config.loginAttemptsPerIp }),
  perAccount: rateLimit({
    ...base,
    limit: config.loginFailuresPerAccount,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${req.valid.body.email}`,
  }),
  passwordChange: rateLimit({
    ...base,
    limit: config.loginFailuresPerAccount,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `user:${req.user.id}`,
  }),
});

module.exports = { createLimiters };
