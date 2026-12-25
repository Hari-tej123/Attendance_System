const path = require('node:path');
const { Client } = require('pg');
const config = require('../src/config');

/**
 * Production runs the app as campus_app, which can read and write data but cannot change tables,
 * switch off triggers or rewrite history. Repeated after every migration, to cover new tables.
 */
async function grantAppRole(password) {
  const client = new Client({ connectionString: config.databaseUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'campus_app'");
    await client.query(`${rowCount ? 'ALTER' : 'CREATE'} ROLE campus_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD ${client.escapeLiteral(password)}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO campus_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO campus_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO campus_app;
      REVOKE UPDATE, DELETE ON audit_logs, attendance_request_history FROM campus_app;
      REVOKE DELETE ON attendance_records FROM campus_app;
      REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM campus_app`);
  } finally {
    await client.end();
  }
}

async function main() {
  const { runner } = await import('node-pg-migrate');
  const done = await runner({
    databaseUrl: config.databaseUrl,
    dir: path.join(__dirname, '../migrations'),
    direction: 'up',
    migrationsTable: 'schema_migrations',
    log: () => {},
  });
  if (process.env.APP_DB_PASSWORD) await grantAppRole(process.env.APP_DB_PASSWORD);
  console.log(done.length ? `Applied ${done.length} migration(s).` : 'Database is up to date.');
}

main().catch((err) => {
  console.error(`Migration failed: ${err.message}`);
  process.exit(1);
});
