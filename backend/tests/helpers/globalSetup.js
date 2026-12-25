const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { TEMPLATE, recreate, urlFor } = require('./databases');

module.exports = async function globalSetup() {
  try {
    await recreate(TEMPLATE);
  } catch (err) {
    throw new Error(`Test database not reachable (${err.code ?? err.message}). Run: docker compose up -d --wait db-test`, { cause: err });
  }
  execFileSync(process.execPath, [path.join(__dirname, '../../scripts/migrate.js')], {
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: urlFor(TEMPLATE), JWT_SECRET: 'x'.repeat(40) },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
};
