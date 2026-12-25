const authService = require('../services/authService');
const { forbidden } = require('../utils/errors');
const { ACCESS_COOKIE } = require('../utils/cookies');

/**
 * Loads the user, roles and permissions from the database on every request, so deactivation,
 * logout and role changes take effect at once.
 */
const authenticate = ({ allowPasswordChange = false } = {}) => async (req, res, next) => {
  req.user = await authService.resolveAccessToken(req.cookies[ACCESS_COOKIE]);
  if (req.user.mustChangePassword && !allowPasswordChange) {
    throw forbidden('PASSWORD_CHANGE_REQUIRED', 'Choose a new password before continuing.');
  }
  next();
};

const requirePermission = (permission) => (req, res, next) => {
  if (!req.user.permissions.includes(permission)) throw forbidden();
  next();
};

module.exports = { authenticate, requirePermission };
