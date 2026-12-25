const { z, text, email, isoDate } = require('./common');
const { code, semesterNo, section, category } = require('./academic');

/** Renames file columns (snake_case) to the names services use. */
const renamed = (shape, names) => z.object(shape).transform((row) =>
  Object.fromEntries(Object.entries(row).map(([key, value]) => [names[key], value])));

const required = (schema) => z.string({ error: 'Required' }).pipe(schema);

module.exports = {
  students: {
    required: ['roll_number', 'full_name', 'email', 'department_code', 'programme_code', 'admission_year', 'semester_no'],
    optional: ['section'],
    maxRows: 1000,
    schema: renamed({
      roll_number: required(code(30)), full_name: required(text(200)), email: required(email), department_code: required(code(20)),
      programme_code: required(code(20)), admission_year: required(z.coerce.number('Use a year such as 2026').int()),
      semester_no: required(semesterNo), section: section.optional(),
    }, {
      roll_number: 'rollNumber', full_name: 'fullName', email: 'email', department_code: 'departmentCode',
      programme_code: 'programmeCode', admission_year: 'admissionYear', semester_no: 'currentSemesterNo', section: 'section',
    }),
  },
  faculty: {
    required: ['faculty_code', 'full_name', 'email', 'department_code', 'designation'],
    maxRows: 1000,
    schema: renamed({
      faculty_code: required(code(30)), full_name: required(text(200)), email: required(email),
      department_code: required(code(20)), designation: required(text(100)),
    }, {
      faculty_code: 'facultyCode', full_name: 'fullName', email: 'email', department_code: 'departmentCode', designation: 'designation',
    }),
  },
  registrations: {
    required: ['roll_number', 'course_code'],
    optional: ['section', 'department_code', 'category', 'effective_from'],
    maxRows: 5000,
    schema: renamed({
      roll_number: required(code(30)), course_code: required(code(20)), section: section.optional(),
      department_code: code(20).optional(), category: z.string().toUpperCase().pipe(category).optional(), effective_from: isoDate.optional(),
    }, {
      roll_number: 'rollNumber', course_code: 'courseCode', section: 'section', department_code: 'departmentCode',
      category: 'category', effective_from: 'effectiveFrom',
    }),
  },
};
