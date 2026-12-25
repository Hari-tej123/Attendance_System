const bcrypt = require('bcrypt');
const config = require('../config');

const hash = (password) => bcrypt.hash(password, config.bcryptRounds);
// Generated passwords have about 80 bits of randomness, so a lower cost is safe and keeps a
// 1000-row import quick.
const hashTemporary = (password) => bcrypt.hash(password, Math.min(config.bcryptRounds, 10));
const matches = (password, passwordHash) => bcrypt.compare(password, passwordHash);

// Compared against when the account does not exist, so both cases take the same time.
let decoy;
async function wasteTime(password) {
  decoy ??= hash('no such account');
  await bcrypt.compare(password, await decoy);
}

module.exports = { hash, hashTemporary, matches, wasteTime };
