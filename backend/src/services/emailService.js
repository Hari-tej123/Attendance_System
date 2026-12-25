const nodemailer = require('nodemailer');
const config = require('../config');
const { withTransaction } = require('../config/db');
const logger = require('../config/logger');
const notifications = require('../repositories/notificationRepository');

const MAX_ATTEMPTS = 5;
const BATCH = 20;
const createTransport = () => nodemailer.createTransport(config.smtpUrl, { connectionTimeout: 10_000, socketTimeout: 20_000 });

/** Job: sends waiting emails. One that fails is tried again later, up to five times. Returns how many were sent. */
async function sendPending(transport = createTransport()) {
  return withTransaction(async (client) => {
    let sent = 0;
    for (const n of await notifications.claimEmails(client, BATCH)) {
      if (!n.isActive) {
        await notifications.setEmailResult(client, n.id, 'NONE');
        continue;
      }
      try {
        await transport.sendMail({
          from: config.mailFrom, to: n.email, subject: n.title, text: `${n.body}\n\n${config.appUrl}/${n.link ?? ''}\n`,
        });
        await notifications.setEmailResult(client, n.id, 'SENT');
        sent += 1;
      } catch (err) {
        // The message can hold the address, so only the code is logged.
        logger.warn({ notificationId: n.id, code: err.code }, 'email could not be sent');
        await notifications.setEmailFailed(client, n.id, MAX_ATTEMPTS);
      }
    }
    return sent;
  });
}

module.exports = { sendPending };
