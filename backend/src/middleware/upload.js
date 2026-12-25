const multer = require('multer');
const { badRequest } = require('../utils/errors');

const single = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 } }).single('file');

/** Keeps one uploaded file in memory as req.file; nothing is written to disk. */
module.exports = [single, (req, res, next) => {
  if (!req.file) throw badRequest('VALIDATION_ERROR', 'Choose a file.', [{ field: 'file', message: 'Required' }]);
  next();
}];
