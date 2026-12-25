const crypto = require('node:crypto');

const randomToken = () => crypto.randomBytes(32).toString('base64url');
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// No look-alike characters: these passwords are read out and typed by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const temporaryPassword = () =>
  Array.from({ length: 14 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

module.exports = { randomToken, sha256, safeEqual, temporaryPassword };
