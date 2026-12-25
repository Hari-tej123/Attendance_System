const { Client } = require('pg');

// Start it with: docker compose up -d --wait db-test
const SERVER = process.env.TEST_DATABASE_URL ?? 'postgres://campus:campus_test@localhost:5434/postgres';
const TEMPLATE = 'campus_test_template';

function urlFor(name) {
  const url = new URL(SERVER);
  url.pathname = `/${name}`;
  return url.toString();
}

async function onServer(fn) {
  const client = new Client({ connectionString: SERVER });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Recreates a test database, empty or copied from the migrated template. */
const recreate = (name, template) => onServer(async (client) => {
  await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${name}${template ? ` TEMPLATE ${template}` : ''}`);
});

module.exports = { TEMPLATE, urlFor, recreate };
