const { z, id, text, isoDate, paging, patchOf } = require('./common');
const { ATTENDANCE_STATUS, SESSION_STATUS } = require('../models/constants');

const reason = text(500);
const topic = z.string().trim().max(300).transform((v) => v || undefined).optional();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the format HH:MM');
const status = z.enum(ATTENDANCE_STATUS);
const percent = z.coerce.number().int('Use a whole number').min(1).max(100);

const policy = {
  name: text(100), requiredPercent: percent.optional(), warningPercent: percent.optional(),
  defaultMark: z.enum(['PRESENT', 'ABSENT']).optional(),
  backdateLimitDays: z.coerce.number().int().min(0).max(365).optional(),
  lockAfterHours: z.coerce.number().int().min(1).max(8760).nullable().optional(),
  minClassesForAlert: z.coerce.number().int().min(1).max(100).optional(),
  correctionWindowDays: z.coerce.number().int().min(0).max(365).optional(),
  escalateAfterDays: z.coerce.number().int().min(1).max(365).optional(),
  allowDocuments: z.boolean().optional(),
  qrTtlSeconds: z.coerce.number().int().min(15).max(900).optional(),
  statuses: z.array(z.strictObject({
    status: z.enum(['ON_DUTY', 'EXCUSED']), treatment: z.enum(['ATTENDED', 'NOT_ATTENDED', 'EXCLUDED']), isEnabled: z.boolean(),
  })).max(2).optional(),
  isDefault: z.boolean().optional(),
};

module.exports = {
  policy: { create: z.strictObject(policy), update: patchOf({ ...policy, isActive: z.boolean() }) },
  day: z.strictObject({ date: isoDate.optional() }),
  list: z.strictObject({
    ...paging, q: z.string().trim().max(100).optional(), offeringId: id.optional(), semesterId: id.optional(),
    status: z.enum(SESSION_STATUS).optional(), from: isoDate.optional(), to: isoDate.optional(),
  }),
  create: z.strictObject({
    offeringId: id, classDate: isoDate, slotId: id.optional(), classTypeId: id.optional(), startTime: time.optional(),
    endTime: time.optional(), topic, confirmDay: z.boolean().optional(),
  }).superRefine((v, issues) => {
    for (const field of ['classTypeId', 'startTime', 'endTime']) {
      if (v.slotId && v[field] !== undefined) issues.addIssue({ code: 'custom', path: [field], message: 'The timetable decides this' });
      if (!v.slotId && v[field] === undefined) issues.addIssue({ code: 'custom', path: [field], message: 'Required' });
    }
  }),
  submit: z.strictObject({ records: z.array(z.strictObject({ studentId: id, status })).min(1).max(2000), topic }),
  updateRecord: z.strictObject({ status, reason }),
  addMissing: z.strictObject({ studentId: id, status, reason }),
  reason: z.strictObject({ reason }),
};
