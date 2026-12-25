const pino = require('pino');
const config = require('./index');

module.exports = pino({
  level: config.logLevel,
  redact: {
    paths: ['password', '*.password', '*.currentPassword', '*.newPassword', '*.temporaryPassword',
      '*.password_hash', '*.passwordHash', 'headers.cookie', 'headers.authorization',
      'req.headers.cookie', 'req.headers.authorization'],
    censor: '[redacted]',
  },
});
