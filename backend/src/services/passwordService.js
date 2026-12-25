const bcrypt = require('bcrypt');
const config = require('../config');

const hash = (password) => bcrypt.hash(password, config.bcryptRounds);
const matches = (password, passwordHash) => bcrypt.compare(password, passwordHash);

// Compared against when the account does not exist, so both cases take the same time.
let decoy;
async function wasteTime(password) {
  decoy ??= hash('no such account');
  await bcrypt.compare(password, await decoy);
}

module.exports = { hash, matches, wasteTime };
