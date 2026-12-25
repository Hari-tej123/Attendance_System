const { z, id, text, email, isoDate, flag, paging, patchOf } = require('./common');
const { COURSE_CATEGORIES, REGISTRATION_STATUS, USER_STATUS } = require('../models/constants');

const code = (max) => text(max).toUpperCase().pipe(z.string().regex(/^[A-Z0-9][A-Z0-9 ./_-]*$/, 'Use letters, numbers, dots, dashes and slashes'));
const instant = z.iso.datetime({ offset: true, message: 'Use an ISO date and time with a time zone' });
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the format HH:MM');
const semesterNo = z.coerce.number().int().min(1).max(10);
const weekday = z.coerce.number().int().min(1).max(7);
const section = text(10).toUpperCase();
const category = z.enum(COURSE_CATEGORIES);
const reason = text(500);
const q = z.string().trim().max(100).optional();
const list = (filters = {}) => z.strictObject({ ...paging, q, ...filters });
const active = flag.optional();

/** Create, update and list schemas for a simple record. */
const crud = (fields, { updateOnly = {}, filters } = {}) => ({
  create: z.strictObject(fields), update: patchOf({ ...fields, ...updateOnly }), list: list(filters),
});
const isActive = z.boolean();

const student = { rollNumber: code(30), fullName: text(200), email, batchId: id, currentSemesterNo: semesterNo, section: section.nullish() };
const facultyMember = { facultyCode: code(30), fullName: text(200), email, departmentId: id, designation: text(100) };
const offering = {
  batchId: id.nullish(), section: section.nullish(), capacity: z.coerce.number().int().min(1).max(10000),
  registrationOpensAt: instant.nullish(), registrationClosesAt: instant.nullish(), requiresApproval: z.boolean().optional(),
  deliveryMode: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']).optional(), policyId: id.optional(),
};
const slot = {
  offeringId: id, classTypeId: id, classroomId: id.nullish(), facultyId: id.nullish(), weekday, startTime: time, endTime: time,
};
const params = (...names) => z.strictObject(Object.fromEntries(names.map((n) => [n, id])));

module.exports = {
  code, semesterNo, section, category,
  params,
  programmes: crud(
    { departmentId: id, code: code(20), name: text(200), durationSemesters: semesterNo },
    { updateOnly: { isActive }, filters: { departmentId: id.optional(), active } }),
  batches: crud(
    { programmeId: id, admissionYear: z.coerce.number().int().min(2000).max(2100), name: text(100) },
    { updateOnly: { isActive }, filters: { programmeId: id.optional(), departmentId: id.optional(), active } }),
  academicYears: crud({ name: z.string().trim().regex(/^\d{4}-\d{4}$/, 'Use the format 2026-2027'), startDate: isoDate, endDate: isoDate }),
  semesters: crud({
    academicYearId: id, term: z.enum(['ODD', 'EVEN']), startDate: isoDate, endDate: isoDate,
    registrationOpensAt: instant.nullish(), registrationClosesAt: instant.nullish(),
    workingWeekdays: z.array(weekday).min(1, 'Choose at least one day').max(7).optional(),
    status: z.enum(['PLANNED', 'ACTIVE', 'CLOSED']).optional(),
  }, { filters: { academicYearId: id.optional(), status: z.enum(['PLANNED', 'ACTIVE', 'CLOSED']).optional() } }),
  calendar: crud({
    eventType: z.enum(['HOLIDAY', 'WORKING_DAY', 'EXAM_PERIOD']), title: text(200), startDate: isoDate, endDate: isoDate,
    followsWeekday: weekday.nullish(),
  }),
  classrooms: crud(
    { code: code(30), building: text(100).nullish(), capacity: z.coerce.number().int().min(1).max(10000).nullish() },
    { updateOnly: { isActive }, filters: { active } }),
  classTypes: crud({ code: code(20), name: text(100) }, { updateOnly: { isActive }, filters: { active } }),
  courses: crud(
    { departmentId: id, code: code(20), name: text(200), credits: z.coerce.number().min(0).max(30).multipleOf(0.5), category, description: z.string().trim().max(5000).nullish() },
    { updateOnly: { isActive }, filters: { departmentId: id.optional(), category: category.optional(), active } }),
  externalCourses: crud({ provider: text(100), code: code(50), title: text(300), durationWeeks: z.coerce.number().int().min(1).max(100).nullish() }),

  students: crud(student, { filters: {
    departmentId: id.optional(), programmeId: id.optional(), batchId: id.optional(), semesterNo: semesterNo.optional(),
    section: section.optional(), status: z.enum(USER_STATUS).optional(),
  } }),
  promote: z.strictObject({ batchId: id, fromSemesterNo: semesterNo }),
  faculty: {
    ...crud(facultyMember, { filters: { departmentId: id.optional(), status: z.enum(USER_STATUS).optional() } }),
    create: z.strictObject({ ...facultyMember, linkExisting: z.boolean().optional() }),
  },
  assignHod: z.strictObject({ departmentId: id, facultyId: id, startDate: isoDate.optional() }),

  offerings: {
    create: z.strictObject({ courseId: id, semesterId: id, departmentId: id.optional(), ...offering }),
    update: patchOf({ ...offering, status: z.enum(['ACTIVE', 'CANCELLED']) }),
    list: list({ semesterId: id.optional(), departmentId: id.optional(), courseId: id.optional(), status: z.enum(['ACTIVE', 'CANCELLED']).optional(), finalized: active }),
  },
  rules: z.strictObject({ rules: z.array(z.strictObject({
    category, departmentId: id.nullish(), programmeId: id.nullish(), batchId: id.nullish(), semesterNo: semesterNo.nullish(), section: section.nullish(),
  })).max(100) }),
  assignFaculty: z.strictObject({ facultyId: id, startDate: isoDate.optional(), endDate: isoDate.nullish() }),
  endAssignment: z.strictObject({ endDate: isoDate.optional() }),

  registrations: {
    create: z.strictObject({ offeringId: id, studentId: id, category: category.optional(), effectiveFrom: isoDate.optional(), exceptionReason: reason.optional() }),
    list: list({ offeringId: id.optional(), studentId: id.optional(), semesterId: id.optional(), status: z.enum(REGISTRATION_STATUS).optional() }),
    update: z.strictObject({ category: category.optional(), effectiveFrom: isoDate.optional(), exceptionReason: reason.optional() })
      .refine((v) => v.category || v.effectiveFrom, 'Provide a category or a start date'),
    bulk: z.strictObject({
      offeringId: id, studentIds: z.array(id).min(1).max(2000).transform((v) => [...new Set(v)]).optional(), dryRun: z.boolean().default(false), exceptionReason: reason.optional(),
    }).refine((v) => v.dryRun || v.studentIds, { path: ['studentIds'], message: 'Choose at least one student' }),
    decision: z.strictObject({ approve: z.boolean(), note: reason.optional() }),
    withdraw: z.strictObject({ reason, effectiveDate: isoDate.optional() }),
    finalize: z.strictObject({ offeringIds: z.array(id).min(1, 'Choose at least one offering').max(500) }),
    self: z.strictObject({ offeringId: id, category: category.optional() }),
  },

  timetables: {
    create: z.strictObject({ semesterId: id, departmentId: id }),
    list: z.strictObject({ semesterId: id.optional(), departmentId: id.optional() }),
    addSlot: z.strictObject({ ...slot, effectiveFrom: isoDate.optional() }),
    updateSlot: patchOf({ ...slot, changeFrom: isoDate }),
    removeSlot: z.strictObject({ endDate: isoDate.optional() }),
    personal: z.strictObject({ semesterId: id.optional() }),
  },

  external: {
    list: list({ status: z.enum(['ENROLLED', 'COMPLETED', 'DROPPED']).optional() }),
    enrol: z.strictObject({ externalCourseId: id, rollNumber: code(30), semesterId: id }),
    complete: z.strictObject({ completedOn: isoDate, score: z.coerce.number().min(0).max(100).nullish(), certificateNo: text(100).nullish() }),
  },

  importQuery: z.strictObject({ dryRun: flag.default(false) }),
  registrationImportQuery: z.strictObject({ dryRun: flag.default(false), semesterId: id }),
};
