const { z, id, text, isoDate, flag, paging } = require('./common');
const { ATTENDANCE_STATUS } = require('../models/constants');

const REQUEST_STATUS = ['PENDING', 'ESCALATED', 'APPROVED', 'REJECTED', 'CANCELLED'];
const note = text(1000);
const listOwn = z.strictObject({ ...paging, status: z.enum(REQUEST_STATUS).optional() });

const period = {
  ...paging, format: z.enum(['json', 'csv', 'xlsx']).default('json'), academicYearId: id.optional(), semesterId: id.optional(),
  offeringId: id.optional(), from: isoDate.optional(), to: isoDate.optional(),
};
const report = (shape) => z.strictObject(shape)
  .refine((v) => !v.from || !v.to || v.from <= v.to, { path: ['to'], message: 'Must not be before the start' });
const department = { departmentId: id.optional() };
const ownReport = { ...period, view: z.enum(['summary', 'classes']).default('summary') };

module.exports = {
  listOwn,
  list: listOwn.extend({ q: z.string().trim().max(100).optional(), offeringId: id.optional(), waiting: flag.optional() }),
  create: z.strictObject({ sessionId: id, requestedStatus: z.enum(ATTENDANCE_STATUS), reason: text(1000) }),
  review: z.strictObject({ decision: z.enum(['APPROVED', 'REJECTED']), note }),
  note: z.strictObject({ note }),
  notifications: z.strictObject({ ...paging, unread: flag.optional() }),
  claim: z.strictObject({ token: z.string().regex(/^[\w-]{43}$/, 'This code is not valid') }),
  reports: {
    own: report(ownReport),
    student: report({ ...ownReport, studentId: id }),
    course: report({ ...paging, format: period.format, offeringId: id, from: period.from, to: period.to }),
    department: report({ ...period, ...department }),
    defaulters: report({ ...period, ...department }),
    trends: report({ ...period, ...department, by: z.enum(['week', 'month']).default('week') }),
  },
};
