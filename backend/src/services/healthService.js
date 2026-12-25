const { pool } = require('../config/db');
const healthRepository = require('../repositories/healthRepository');

async function isHealthy() {
  try {
    await healthRepository.ping(pool);
    return true;
  } catch {
    return false;
  }
}

module.exports = { isHealthy };
