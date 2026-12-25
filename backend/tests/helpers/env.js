const { urlFor } = require('./databases');

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: urlFor(`campus_test_w${process.env.JEST_WORKER_ID}`),
  JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
  BCRYPT_ROUNDS: '4',
  LOG_LEVEL: 'silent',
});
