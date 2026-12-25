const { toEntities } = require('../models/rowMapper');
const createCrudRepository = require('./crudRepository');

const programmes = createCrudRepository({
  table: 'programmes',
  from: 'programmes t JOIN departments d ON d.id = t.department_id',
  select: 't.*, d.code AS department_code',
  institute: 'd.institute_id',
  columns: { departmentId: 'department_id', code: 'code', name: 'name', durationSemesters: 'duration_semesters', isActive: 'is_active' },
  filters: { departmentId: 't.department_id', active: 't.is_active' },
  search: ['t.code', 't.name'],
  orderBy: 'd.code, t.code',
});

const batches = createCrudRepository({
  table: 'batches',
  from: 'batches t JOIN programmes p ON p.id = t.programme_id JOIN departments d ON d.id = p.department_id',
  select: `t.*, p.code AS programme_code, p.name AS programme_name, p.duration_semesters,
           d.id AS department_id, d.code AS department_code`,
  institute: 'd.institute_id',
  columns: { programmeId: 'programme_id', admissionYear: 'admission_year', name: 'name', isActive: 'is_active' },
  filters: { programmeId: 't.programme_id', departmentId: 'd.id', active: 't.is_active' },
  search: ['t.name'],
  orderBy: 't.admission_year DESC, d.code, p.code',
});

const academicYears = createCrudRepository({
  table: 'academic_years',
  ownsInstitute: true,
  columns: { name: 'name', startDate: 'start_date', endDate: 'end_date' },
  search: ['t.name'],
  orderBy: 't.start_date DESC',
});

const semesters = createCrudRepository({
  table: 'semesters',
  from: 'semesters t JOIN academic_years y ON y.id = t.academic_year_id',
  select: 't.*, y.name AS academic_year, y.start_date AS year_start, y.end_date AS year_end',
  institute: 'y.institute_id',
  columns: {
    academicYearId: 'academic_year_id', term: 'term', startDate: 'start_date', endDate: 'end_date',
    registrationOpensAt: 'registration_opens_at', registrationClosesAt: 'registration_closes_at',
    workingWeekdays: 'working_weekdays', status: 'status',
  },
  filters: { academicYearId: 't.academic_year_id', status: 't.status' },
  orderBy: 't.start_date DESC',
});
semesters.findCurrent = async (db, instituteId, today) => {
  const { rows } = await db.query(
    `SELECT s.id FROM semesters s JOIN academic_years y ON y.id = s.academic_year_id
     WHERE y.institute_id = $1 AND s.status <> 'CLOSED'
     ORDER BY ($2::date BETWEEN s.start_date AND s.end_date) DESC, (s.status = 'ACTIVE') DESC, s.start_date DESC
     LIMIT 1`, [instituteId, today]);
  return rows[0]?.id ?? null;
};
semesters.hasRegistrations = async (db, id) => (await db.query(
  `SELECT 1 FROM course_registrations r JOIN course_offerings o ON o.id = r.offering_id
   WHERE o.semester_id = $1 AND r.status = 'ACTIVE' LIMIT 1`, [id])).rowCount > 0;

semesters.hasSessionsOutside = async (db, id, startDate, endDate) => (await db.query(
  `SELECT 1 FROM attendance_sessions s JOIN course_offerings o ON o.id = s.offering_id
   WHERE o.semester_id = $1 AND s.status <> 'CANCELLED' AND s.class_date NOT BETWEEN $2 AND $3 LIMIT 1`,
  [id, startDate, endDate])).rowCount > 0;

/** Semesters whose dates include the given one. */
semesters.listOn = async (db, instituteId, date) => toEntities((await db.query(
  `SELECT s.* FROM semesters s JOIN academic_years y ON y.id = s.academic_year_id
   WHERE y.institute_id = $1 AND $2 BETWEEN s.start_date AND s.end_date ORDER BY s.id`, [instituteId, date])).rows);

semesters.listBetween = async (db, instituteId, from, to) => toEntities((await db.query(
  `SELECT s.* FROM semesters s JOIN academic_years y ON y.id = s.academic_year_id
   WHERE y.institute_id = $1 AND s.start_date <= $3 AND s.end_date >= $2 ORDER BY s.id`, [instituteId, from, to])).rows);

const calendar = createCrudRepository({
  table: 'academic_calendar',
  from: 'academic_calendar t JOIN semesters s ON s.id = t.semester_id JOIN academic_years y ON y.id = s.academic_year_id',
  select: 't.*, s.start_date AS semester_start, s.end_date AS semester_end',
  institute: 'y.institute_id',
  columns: {
    semesterId: 'semester_id', eventType: 'event_type', title: 'title', startDate: 'start_date',
    endDate: 'end_date', followsWeekday: 'follows_weekday',
  },
  filters: { semesterId: 't.semester_id' },
  orderBy: 't.start_date, t.id',
});
calendar.listOn = async (db, semesterId, date) => toEntities((await db.query(
  'SELECT * FROM academic_calendar WHERE semester_id = $1 AND $2 BETWEEN start_date AND end_date ORDER BY id',
  [semesterId, date])).rows);
calendar.listAll = async (db, semesterId) => toEntities((await db.query(
  'SELECT * FROM academic_calendar WHERE semester_id = $1 ORDER BY id', [semesterId])).rows);
calendar.remove = (db, id) => db.query('DELETE FROM academic_calendar WHERE id = $1', [id]);

const classrooms = createCrudRepository({
  table: 'classrooms',
  ownsInstitute: true,
  columns: { code: 'code', building: 'building', capacity: 'capacity', isActive: 'is_active' },
  filters: { active: 't.is_active' },
  search: ['t.code', 't.building'],
  orderBy: 't.code',
});

const classTypes = createCrudRepository({
  table: 'class_types',
  ownsInstitute: true,
  columns: { code: 'code', name: 'name', isActive: 'is_active' },
  filters: { active: 't.is_active' },
  orderBy: 't.name',
});

const courses = createCrudRepository({
  table: 'courses',
  from: 'courses t JOIN departments d ON d.id = t.department_id',
  select: 't.*, d.code AS department_code, d.name AS department_name',
  ownsInstitute: true,
  columns: {
    departmentId: 'department_id', code: 'code', name: 'name', credits: 'credits', category: 'category',
    description: 'description', isActive: 'is_active',
  },
  filters: { departmentId: 't.department_id', category: 't.category', active: 't.is_active' },
  search: ['t.code', 't.name'],
  orderBy: 't.code',
});

const externalCourses = createCrudRepository({
  table: 'external_courses',
  ownsInstitute: true,
  columns: { provider: 'provider', code: 'code', title: 'title', durationWeeks: 'duration_weeks' },
  search: ['t.code', 't.title'],
  orderBy: 't.provider, t.code',
});

module.exports = {
  programmes, batches, academicYears, semesters, calendar, classrooms, classTypes, courses, externalCourses,
};
