const path = require('node:path');
const config = require('../src/config');

async function main() {
  const { runner } = await import('node-pg-migrate');
  const done = await runner({
    databaseUrl: config.databaseUrl,
    dir: path.join(__dirname, '../migrations'),
    direction: 'up',
    migrationsTable: 'schema_migrations',
    log: () => {},
  });
  console.log(done.length ? `Applied ${done.length} migration(s).` : 'Database is up to date.');
}

main().catch((err) => {
  console.error(`Migration failed: ${err.message}`);
  process.exit(1);
});
