const { toEntity } = require('../models/rowMapper');

/** Version 1 serves one institute, created by the reference-data migration. */
async function findOnly(db) {
  return toEntity((await db.query('SELECT id, code, name FROM institutes ORDER BY id LIMIT 1')).rows[0]);
}

module.exports = { findOnly };
