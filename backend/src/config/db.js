const { Pool, types } = require('pg');
const config = require('./index');
const logger = require('./logger');

types.setTypeParser(types.builtins.INT8, Number); // ids stay far below 2^53
types.setTypeParser(types.builtins.NUMERIC, Number); // credits and scores only
types.setTypeParser(types.builtins.DATE, (v) => v); // class dates are plain dates, not instants

// CURRENT_DATE in queries must be the date in India. Instants are not affected. The time limits stop
// one runaway query or forgotten transaction from holding up everyone else. JIT
// compiles a query to machine code first, which takes longer than running most of ours.
const pool = new Pool({
  connectionString: config.databaseUrl, max: 10, connectionTimeoutMillis: 5000, 
  options: '-c TimeZone=Asia/Kolkata -c jit=off -c statement_timeout=30s -c idle_in_transaction_session_timeout=60s',
});
pool.on('error', (err) => logger.error({ err }, 'idle database connection failed'));

/**
 * Runs fn(client) in one transaction: commits if it resolves, rolls back if it throws. With
 * dryRun it does everything, returns the result and then rolls back.
 */
async function withTransaction(fn, { dryRun = false } = {}) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch((rollbackErr) => { broken = rollbackErr; });
    throw err;
  } finally {
    client.release(broken);
  }
}

module.exports = { pool, withTransaction };
