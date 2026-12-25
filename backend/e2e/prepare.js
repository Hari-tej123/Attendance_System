// Fills one database with fresh demo data (about 40 seconds). Each browser-test server gets a copy.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { recreate, urlFor } = require('../tests/helpers/databases');

const env = {
  ...process.env, NODE_ENV: 'test', DATABASE_URL: urlFor('campus_e2e_template'), JWT_SECRET: 'x'.repeat(40), BCRYPT_ROUNDS: '4', LOG_LEVEL: 'warn',
};

recreate('campus_e2e_template').then(() => {
  for (const script of ['migrate.js', 'seed.js']) execFileSync(process.execPath, [path.join(__dirname, '../scripts', script)], { env, stdio: 'inherit' });
}).catch((err) => {
  console.error(`${err.message}. Is the test database running? docker compose up -d --wait db-test`);
  process.exit(1);
});
