const { Pool, types } = require('pg');
const config = require('./index');
const logger = require('./logger');

types.setTypeParser(types.builtins.INT8, Number); // ids stay far below 2^53
types.setTypeParser(types.builtins.DATE, (v) => v); // class dates are plain dates, not instants

const pool = new Pool({ connectionString: config.databaseUrl, max: 10, connectionTimeoutMillis: 5000 });
pool.on('error', (err) => logger.error({ err }, 'idle database connection failed'));

/** Runs fn(client) in one transaction: commits if it resolves, rolls back if it throws. */
async function withTransaction(fn) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch((rollbackErr) => { broken = rollbackErr; });
    throw err;
  } finally {
    client.release(broken);
  }
}

module.exports = { pool, withTransaction };
