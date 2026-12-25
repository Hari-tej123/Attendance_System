class AppError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (code, message, details) => new AppError(400, code, message, details);
const unauthenticated = (code = 'UNAUTHENTICATED', message = 'Please log in.') => new AppError(401, code, message);
const forbidden = (code = 'FORBIDDEN', message = 'You do not have access to this.') => new AppError(403, code, message);
const notFound = (what) => new AppError(404, 'NOT_FOUND', `${what} not found.`);
const conflict = (code, message, details) => new AppError(409, code, message, details);

module.exports = { AppError, badRequest, unauthenticated, forbidden, notFound, conflict };
