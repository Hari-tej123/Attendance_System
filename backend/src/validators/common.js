const { z } = require('zod');

const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const text = (max) => z.string().trim().min(1, 'Required').max(max);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));
const isoDate = z.iso.date('Use the format YYYY-MM-DD');
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');
const paging = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};
const idParams = z.strictObject({ id });
/** A PATCH body: every field optional, at least one present. */
const patchOf = (shape) => z.strictObject(shape).partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change');

module.exports = { z, id, text, email, isoDate, flag, paging, idParams, patchOf };
