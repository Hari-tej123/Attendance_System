const logger = require('../config/logger');
const { AppError } = require('../utils/errors');
const { fail } = require('../utils/respond');

const notFoundHandler = (req, res) => fail(res, 404, 'NOT_FOUND', 'Not found.');

function translate(err) {
  if (err instanceof AppError) return err;
  if (err.type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', 'The request is not valid JSON.');
  if (err.type === 'entity.too.large') return new AppError(413, 'TOO_LARGE', 'The request is too large.');
  if (err instanceof URIError) return new AppError(400, 'BAD_REQUEST', 'The address is not valid.');
  // Services check rules first; these catch a race that only the database can see.
  if (err.code === '22021') return new AppError(400, 'VALIDATION_ERROR', 'The text contains a character that is not allowed.');
  if (err.code === '57014') return new AppError(503, 'TOO_SLOW', 'This took too long. Try again, or choose a shorter period.');
  if (err.code === '23505') return new AppError(409, 'DUPLICATE', 'This already exists.');
  if (err.code === '23503') return new AppError(409, 'REFERENCE_CONFLICT', 'A linked record is missing or in use.');
  if (err.code === '23P01') return new AppError(409, 'DATES_OVERLAP', 'These dates overlap an existing record.');
  if (err.name === 'MulterError') {
    return err.code === 'LIMIT_FILE_SIZE'
      ? new AppError(413, 'TOO_LARGE', 'The file is larger than 2 MB.')
      : new AppError(400, 'INVALID_UPLOAD', 'Send one file in the field "file".');
  }
  return null;
}

// eslint-disable-next-line no-unused-vars -- Express recognises error handlers by their four arguments
function errorHandler(err, req, res, next) {
  const known = translate(err);
  if (known) return fail(res, known.status, known.code, known.message, known.details);
  // Database errors carry row values in `detail`, so only safe fields are logged.
  logger.error({ requestId: req.id, code: err.code, message: err.message, stack: err.stack }, 'unhandled error');
  return fail(res, 500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.', { requestId: req.id });
}

module.exports = { notFoundHandler, errorHandler };
