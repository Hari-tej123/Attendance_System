const config = require('./config');
const { pool } = require('./config/db');
const logger = require('./config/logger');
const createApp = require('./app');
const startJobs = require('./jobs');

const server = createApp().listen(config.port, (err) => {
  if (err) {
    logger.fatal({ code: err.code }, 'could not start');
    process.exit(1);
  }
  logger.info({ port: config.port }, 'CampusAttend is running');
});

const stopJobs = startJobs();

function shutDown() {
  logger.info('shutting down');
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    await stopJobs();
    await pool.end();
    process.exit(0);
  });
}
process.on('SIGTERM', shutDown);
process.on('SIGINT', shutDown);
