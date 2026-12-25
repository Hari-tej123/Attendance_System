const { z, id, isoDate, flag, paging } = require('./common');
const { ATTENDANCE_STATUS } = require('../models/constants');

const q = z.string().trim().max(100).optional();
const standing = z.enum(['GOOD', 'WARNING', 'BELOW', 'NO_CLASSES']).optional();
const semesterId = id.optional();
const departmentId = id.optional();

module.exports = {
  semester: z.strictObject({ semesterId }),
  department: z.strictObject({ semesterId, departmentId }),
  departmentList: z.strictObject({ ...paging, semesterId, departmentId, q }),
  departmentStudents: z.strictObject({ ...paging, semesterId, departmentId, q, standing }),
  courseStudents: z.strictObject({ ...paging, q, standing }),
  unsubmitted: z.strictObject({ ...paging, semesterId, departmentId, offeringId: id.optional(), mine: flag.optional() }),
  history: z.strictObject({
    ...paging, offeringId: id.optional(), semesterId, from: isoDate.optional(), to: isoDate.optional(),
    status: z.enum(ATTENDANCE_STATUS).optional(), exempt: flag.optional(),
  }),
  month: z.strictObject({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Use the format YYYY-MM') }),
  studentCourse: z.strictObject({ id, offeringId: id }),
  target: z.strictObject({ target: z.coerce.number('Enter a whole number from 1 to 100').int('Use a whole number').min(1, 'Use 1 or more').max(100, 'Use 100 or less').optional() }),
  ownCourse: z.strictObject({ offeringId: id }),
};
