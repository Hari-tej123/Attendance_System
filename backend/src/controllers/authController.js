const authService = require('../services/authService');
const contextOf = require('../utils/context');
const { ok } = require('../utils/respond');
const { REFRESH_COOKIE, setSessionCookies, clearSessionCookies } = require('../utils/cookies');
const { issueCsrfToken } = require('../middleware/csrf');

const publicUser = ({ id, email, fullName, roles, permissions, mustChangePassword }) =>
  ({ id, email, fullName, roles, permissions, mustChangePassword });

async function startSession(res, session, message) {
  const user = await authService.resolveAccessToken(session.accessToken);
  setSessionCookies(res, session);
  return ok(res, publicUser(user), { meta: message ? { message } : null });
}

module.exports = {
  csrf: (req, res) => ok(res, { csrfToken: issueCsrfToken(req, res) }),

  login: async (req, res) => startSession(res, await authService.login(req.valid.body, contextOf(req))),

  me: (req, res) => ok(res, publicUser(req.user)),

  async refresh(req, res) {
    try {
      setSessionCookies(res, await authService.refresh(req.cookies[REFRESH_COOKIE], contextOf(req)));
    } catch (err) {
      if (err.status === 401) clearSessionCookies(res);
      throw err;
    }
    ok(res);
  },

  async logout(req, res) {
    await authService.logout(req.cookies[REFRESH_COOKIE], contextOf(req));
    clearSessionCookies(res);
    ok(res);
  },

  changePassword: async (req, res) =>
    startSession(res, await authService.changePassword(req.valid.body, contextOf(req)), 'Password changed.'),
};
