const ROLES = Object.freeze({ STUDENT: 'STUDENT', FACULTY: 'FACULTY', HOD: 'HOD', ADMIN: 'ADMIN' });
const USER_STATUS = Object.freeze({ ACTIVE: 'ACTIVE', INACTIVE: 'INACTIVE' });

const PERMISSIONS = Object.freeze({
  DEPARTMENTS_VIEW: 'departments.view',
  DEPARTMENTS_MANAGE: 'departments.manage',
  USERS_MANAGE: 'users.manage',
  ROLES_MANAGE: 'roles.manage',
  AUDIT_VIEW: 'audit.view',
  ACADEMICS_VIEW: 'academics.view',
  ACADEMICS_MANAGE: 'academics.manage',
  STUDENTS_VIEW: 'students.view',
  STUDENTS_MANAGE: 'students.manage',
  FACULTY_VIEW: 'faculty.view',
  FACULTY_MANAGE: 'faculty.manage',
  COURSES_VIEW: 'courses.view',
  COURSES_MANAGE: 'courses.manage',
  OFFERINGS_VIEW: 'offerings.view',
  REGISTRATIONS_VIEW: 'registrations.view',
  REGISTRATIONS_MANAGE: 'registrations.manage',
  REGISTRATIONS_DECIDE: 'registrations.decide',
  TIMETABLE_VIEW: 'timetable.view',
  TIMETABLE_MANAGE: 'timetable.manage',
  EXTERNAL_MANAGE: 'external.manage',
  STUDENT_SELF: 'student.self',
  FACULTY_SELF: 'faculty.self',
  POLICIES_MANAGE: 'policies.manage',
  ATTENDANCE_VIEW: 'attendance.view',
  ATTENDANCE_MARK: 'attendance.mark',
  ATTENDANCE_UNLOCK: 'attendance.unlock',
  DEPARTMENTS_MONITOR: 'departments.monitor',
  INSTITUTE_MONITOR: 'institute.monitor',
  REQUESTS_REVIEW: 'requests.review',
  REPORTS_VIEW: 'reports.view',
});

// Administrators always keep these, so the institute can never lock itself out.
const ADMIN_REQUIRED_PERMISSIONS = Object.freeze([PERMISSIONS.USERS_MANAGE, PERMISSIONS.ROLES_MANAGE]);

const COURSE_CATEGORIES = Object.freeze(['CORE', 'OPEN_ELECTIVE', 'PROFESSIONAL_ELECTIVE', 'MINOR', 'HONORS', 'NPTEL', 'OTHER']);

const REGISTRATION_STATUS = Object.freeze({
  PENDING: 'PENDING', ACTIVE: 'ACTIVE', REJECTED: 'REJECTED', CANCELLED: 'CANCELLED', WITHDRAWN: 'WITHDRAWN',
});

const ATTENDANCE_STATUS = Object.freeze(['PRESENT', 'ABSENT', 'ON_DUTY', 'EXCUSED']);
const SESSION_STATUS = Object.freeze({ OPEN: 'OPEN', SUBMITTED: 'SUBMITTED', CANCELLED: 'CANCELLED' });

module.exports = {
  ATTENDANCE_STATUS, SESSION_STATUS, COURSE_CATEGORIES, REGISTRATION_STATUS, ROLES, USER_STATUS, PERMISSIONS,
  ADMIN_REQUIRED_PERMISSIONS,
};
