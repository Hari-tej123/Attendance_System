const crypto = require('node:crypto');
const config = require('../config');
const { forbidden } = require('../utils/errors');
const { randomToken, safeEqual } = require('../utils/tokens');

const COOKIE = 'ca_csrf';
const sign = (nonce) => crypto.createHmac('sha256', config.jwtSecret).update(`csrf:${nonce}`).digest('base64url');

function isGenuine(token) {
  const [nonce, signature, extra] = String(token ?? '').split('.');
  return Boolean(nonce && signature) && extra === undefined && safeEqual(signature, sign(nonce));
}

/** Returns the token the page must echo in X-CSRF-Token, reusing a valid one so open tabs agree. */
function issueCsrfToken(req, res) {
  const existing = req.cookies[COOKIE];
  if (isGenuine(existing)) return existing;
  const nonce = randomToken();
  const token = `${nonce}.${sign(nonce)}`;
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: config.isProduction, path: '/api/v1' });
  return token;
}

function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const cookie = req.cookies[COOKIE];
  const header = req.get('X-CSRF-Token');
  if (req.get('Sec-Fetch-Site') === 'cross-site' || !header || !isGenuine(cookie) || !safeEqual(cookie, header)) {
    throw forbidden('CSRF_INVALID', 'Your page is out of date. Reload it and try again.');
  }
  next();
}

module.exports = { issueCsrfToken, csrfProtection };
