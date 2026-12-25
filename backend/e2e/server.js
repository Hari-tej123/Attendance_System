// Starts the app for the browser tests with its own copy of the demo data; see prepare.js.
const { recreate, urlFor } = require('../tests/helpers/databases');

const name = process.env.E2E_DATABASE;
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: urlFor(name), JWT_SECRET: 'browser-test-secret-browser-test-secret', BCRYPT_ROUNDS: '4', LOG_LEVEL: 'warn',
  APP_URL: `http://localhost:${process.env.PORT}`,
});

recreate(name, 'campus_e2e_template').then(() => require('../src/server')).catch((err) => {
  console.error(err.message);
  process.exit(1);
});
