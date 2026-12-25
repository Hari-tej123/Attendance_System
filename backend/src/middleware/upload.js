const multer = require('multer');
const { badRequest } = require('../utils/errors');

// One file is kept in memory as req.file; nothing is written to disk.
const single = (fields) => multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields } }).single('file');

const requiredFile = [single(0), (req, res, next) => {
  if (!req.file) throw badRequest('VALIDATION_ERROR', 'Choose a file.', [{ field: 'file', message: 'Required' }]);
  next();
}];

/** A form with a file that may be left out. Use it before validating the body. */
const optionalFile = single(5);

module.exports = { requiredFile, optionalFile };
