const config = require('../config');

const ACCESS_COOKIE = 'ca_access';
const REFRESH_COOKIE = 'ca_refresh';
const base = { httpOnly: true, sameSite: 'strict', secure: config.isProduction };
const accessOptions = { ...base, path: '/api/v1' };
const refreshOptions = { ...base, path: '/api/v1/auth' };

function setSessionCookies(res, { accessToken, refreshToken, expiresAt }) {
  res.cookie(ACCESS_COOKIE, accessToken, { ...accessOptions, maxAge: config.accessTokenTtlMs });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...refreshOptions, expires: expiresAt });
}

function clearSessionCookies(res) {
  res.clearCookie(ACCESS_COOKIE, accessOptions);
  res.clearCookie(REFRESH_COOKIE, refreshOptions);
}

module.exports = { ACCESS_COOKIE, REFRESH_COOKIE, setSessionCookies, clearSessionCookies };
