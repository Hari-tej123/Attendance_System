const { toEntities } = require('../models/rowMapper');
const { Params, searchCondition, allOf, offeringScope } = require('./sql');

// Statistics of one semester, or of several: semesterId may be a list. Only submitted classes count, and each offering's policy says how a
// status counts. `scope` limits every query; see accessService.

const inSemester = (p, semesterId) => (Array.isArray(semesterId) ? `o.semester_id = ANY(${p.add(semesterId)}::bigint[])` : `o.semester_id = ${p.add(semesterId)}`);
const between = (p, { from, to }) => [from && `s.class_date >= ${p.add(from)}`, to && `s.class_date <= ${p.add(to)}`];
const counted = (p, dates) => `attendance_records a JOIN attendance_sessions s ON ${allOf(['s.id = a.session_id', "s.status = 'SUBMITTED'", ...between(p, dates)])}`;
const TREATMENT = 'attendance_policy_statuses ps ON ps.policy_id = o.policy_id AND ps.status = a.status';
const ATTENDED = `count(*) FILTER (WHERE ps.treatment = 'ATTENDED')`;
const TOTAL = `count(*) FILTER (WHERE ps.treatment <> 'EXCLUDED')`;

/** The rule of calculationService.summarise, in SQL, so lists can be filtered and paged. */
const STANDING = `CASE WHEN total = 0 THEN 'NO_CLASSES' WHEN 100 * attended < required_percent * total THEN 'BELOW'
  WHEN 100 * attended < warning_percent * total THEN 'WARNING' ELSE 'GOOD' END`;

/**
 * The CTE `counted`: attended and total for each student and course in `mine`. For the whole institute it
 * reads the records without joining `mine`, because PostgreSQL shares only such a scan between processor cores.
 */
function perStudent(p, { whole, pairs, dates }) {
  const from = whole ? 'course_offerings o' : 'mine o';
  const offering = whole ? 'o.id' : 'o.offering_id';
  return `counted AS (
      SELECT a.offering_id, a.student_id, ${ATTENDED} AS attended, ${TOTAL} AS total
      FROM ${from} JOIN ${counted(p, dates)} ON a.offering_id = ${offering} ${pairs && !whole ? 'AND a.student_id = o.student_id' : ''} JOIN ${TREATMENT}
      ${whole ? 'WHERE o.id = ANY(ARRAY(SELECT DISTINCT offering_id FROM mine))' : ''} GROUP BY a.offering_id, a.student_id)`;
}

/** Runs a query built on a CTE called `rows`, one page at a time. */
async function pageOfRows(db, ctes, { where, orderBy }, p, { page, pageSize }) {
  const count = `SELECT count(*) AS n FROM rows WHERE ${where}`;
  const values = [...p.values, pageSize, (page - 1) * pageSize];
  const { rows } = await db.query(
    `${ctes} SELECT *, count(*) OVER () AS full_count FROM rows WHERE ${where}
     ORDER BY ${orderBy} LIMIT $${values.length - 1} OFFSET $${values.length}`, values);
  // A page past the end has no row to carry the total.
  const total = rows[0]?.full_count ?? (page > 1 ? (await db.query(`${ctes} ${count}`, p.values)).rows[0].n : 0);
  rows.forEach((row) => { delete row.full_count; });
  return { items: toEntities(rows), total };
}

/** Students registered now, one row per student and course, with counts and standing. */
function enrolments(p, semesterId, scope, { q, offeringId, studentId, ...dates } = {}) {
  // An HOD also sees the department's own students in other departments' courses.
  const visible = scope.all ? null
    : `(${offeringScope(p, scope)} OR pr.department_id = ANY(${p.add(scope.departmentIds)}::bigint[]))`;
  const where = allOf([
    inSemester(p, semesterId), `r.status = 'ACTIVE'`, visible,
    offeringId === undefined ? null : `o.id = ${p.add(offeringId)}`, studentId === undefined ? null : `r.student_id = ${p.add(studentId)}`,
    searchCondition(p, ['st.roll_number', 'u.full_name', 'c.code', 'c.name'], q),
  ]);
  return `WITH mine AS MATERIALIZED (
      SELECT r.student_id, r.offering_id, st.roll_number, u.full_name, d.code AS department_code,
        c.code AS course_code, c.name AS course_name, o.section, o.policy_id, sem.term, y.name AS academic_year, pol.required_percent, pol.warning_percent
      FROM course_registrations r JOIN course_offerings o ON o.id = r.offering_id JOIN courses c ON c.id = o.course_id
      JOIN semesters sem ON sem.id = o.semester_id JOIN academic_years y ON y.id = sem.academic_year_id
      JOIN attendance_policies pol ON pol.id = o.policy_id JOIN students st ON st.id = r.student_id JOIN users u ON u.id = st.user_id
      JOIN batches b ON b.id = st.batch_id JOIN programmes pr ON pr.id = b.programme_id JOIN departments d ON d.id = pr.department_id
      WHERE ${where}),
    ${perStudent(p, { whole: scope.all && !offeringId && !studentId && !q, pairs: true, dates })},
    sums AS (
      SELECT m.*, COALESCE(k.attended, 0) AS attended, COALESCE(k.total, 0) AS total
      FROM mine m LEFT JOIN counted k ON k.offering_id = m.offering_id AND k.student_id = m.student_id),
    rows AS (
      SELECT student_id, offering_id, roll_number, full_name, department_code, course_code, course_name, section, term, academic_year,
        required_percent, warning_percent, attended, total, ${STANDING} AS standing FROM sums)`;
}

async function listEnrolments(db, semesterId, scope, { standing, page, pageSize, ...filter }) {
  const p = new Params();
  const ctes = enrolments(p, semesterId, scope, filter);
  const where = standing ? `standing = ${p.add(standing)}` : 'TRUE';
  // Lowest attendance first, except for one course, which reads like a class list.
  const orderBy = filter.offeringId !== undefined && !standing ? 'roll_number' : 'attended::numeric / NULLIF(total, 0) NULLS LAST, roll_number, course_code';
  return pageOfRows(db, ctes, { where, orderBy }, p, { page, pageSize });
}

/** Students below the requirement: how many people, and how many student-course pairs. */
async function countBelow(db, semesterId, scope) {
  const p = new Params();
  const ctes = enrolments(p, semesterId, scope);
  const { rows } = await db.query(
    `${ctes} SELECT count(*) AS enrolments, count(DISTINCT student_id) AS students FROM rows WHERE standing = 'BELOW'`, p.values);
  return rows[0];
}

/** One row per active offering. Course totals include students who have since withdrawn. */
function courses(p, semesterId, scope, { q, offeringId, ...dates } = {}) {
  const where = allOf([
    inSemester(p, semesterId), `o.status = 'ACTIVE'`, offeringScope(p, scope),
    offeringId === undefined ? null : `o.id = ${p.add(offeringId)}`, searchCondition(p, ['c.code', 'c.name'], q),
  ]);
  return `WITH mine AS MATERIALIZED (
      SELECT o.id, o.id AS offering_id, o.department_id, d.code AS department_code, d.name AS department_name, c.code AS course_code,
        c.name AS course_name, o.section, o.policy_id, o.finalized_at, sem.term, y.name AS academic_year, pol.required_percent, pol.warning_percent,
        ARRAY(SELECT u.full_name::text FROM faculty_assignments fa JOIN faculty f ON f.id = fa.faculty_id JOIN users u ON u.id = f.user_id
          WHERE fa.offering_id = o.id AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE) ORDER BY u.full_name) AS faculty_names
      FROM course_offerings o JOIN courses c ON c.id = o.course_id JOIN departments d ON d.id = o.department_id
      JOIN semesters sem ON sem.id = o.semester_id JOIN academic_years y ON y.id = sem.academic_year_id
      JOIN attendance_policies pol ON pol.id = o.policy_id WHERE ${where}),
    ${perStudent(p, { whole: scope.all && !offeringId && !q, dates })},
    totals AS (SELECT offering_id AS id, sum(attended) AS attended, sum(total) AS total FROM counted GROUP BY offering_id),
    people AS (
      SELECT o.id, count(*) AS students,
        count(*) FILTER (WHERE k.total > 0 AND 100 * k.attended < o.required_percent * k.total) AS below
      FROM mine o JOIN course_registrations r ON r.offering_id = o.id AND r.status = 'ACTIVE'
      LEFT JOIN counted k ON k.offering_id = o.id AND k.student_id = r.student_id GROUP BY o.id),
    held AS (
      SELECT o.id, count(*) FILTER (WHERE s.status = 'SUBMITTED') AS classes, count(*) FILTER (WHERE s.status = 'CANCELLED') AS cancelled,
        max(s.class_date) FILTER (WHERE s.status = 'SUBMITTED') AS last_class_date
      FROM mine o JOIN attendance_sessions s ON ${allOf(['s.offering_id = o.id', ...between(p, dates)])} GROUP BY o.id),
    rows AS (
      SELECT m.offering_id, m.department_id, m.department_code, m.department_name, m.course_code, m.course_name, m.section, m.term, m.academic_year,
        m.faculty_names, m.finalized_at, m.required_percent, m.warning_percent, h.last_class_date,
        COALESCE(p.students, 0) AS students, COALESCE(p.below, 0) AS below, COALESCE(h.classes, 0) AS classes,
        COALESCE(h.cancelled, 0) AS cancelled, COALESCE(t.attended, 0) AS attended, COALESCE(t.total, 0) AS total
      FROM mine m LEFT JOIN totals t USING (id) LEFT JOIN people p USING (id) LEFT JOIN held h USING (id))`;
}
const COURSE_ORDER = 'course_code, section, offering_id';

async function listCourses(db, semesterId, scope, { page, pageSize, ...filter }) {
  const p = new Params();
  return pageOfRows(db, courses(p, semesterId, scope, filter), { where: 'TRUE', orderBy: COURSE_ORDER }, p, { page, pageSize });
}

/** Every course in scope, for totals. Also finds one course: pass offeringId. */
async function allCourses(db, semesterId, scope, filter = {}) {
  const p = new Params();
  return toEntities((await db.query(`${courses(p, semesterId, scope, filter)} SELECT * FROM rows ORDER BY ${COURSE_ORDER}`, p.values)).rows);
}

/** Attendance by week (from Monday) and by month. Returns [{ week, month, classes, attended, total }], one of week or month set. */
async function trend(db, semesterId, scope, { offeringId, studentId, ...dates } = {}) {
  const p = new Params();
  const where = allOf([
    inSemester(p, semesterId), ...between(p, dates), `o.status = 'ACTIVE'`, offeringScope(p, scope),
    offeringId === undefined ? null : `o.id = ${p.add(offeringId)}`, studentId === undefined ? null : `a.student_id = ${p.add(studentId)}`,
  ]);
  return toEntities((await db.query(
    `WITH per_class AS (
       SELECT s.id, s.class_date::timestamp AS held, ${ATTENDED} AS attended, ${TOTAL} AS total
       FROM course_offerings o JOIN attendance_records a ON a.offering_id = o.id
       JOIN attendance_sessions s ON s.id = a.session_id AND s.status = 'SUBMITTED' JOIN ${TREATMENT}
       WHERE ${where} GROUP BY s.id)
     SELECT date_trunc('week', held)::date AS week, date_trunc('month', held)::date AS month,
       count(*) AS classes, sum(attended) AS attended, sum(total) AS total
     FROM per_class GROUP BY GROUPING SETS ((date_trunc('week', held)), (date_trunc('month', held)))
     ORDER BY 1, 2`, p.values)).rows);
}

// ---- Classes without attendance

/**
 * A CTE `due`: classes that have ended and have no attendance. Either the timetable has a class and
 * nothing was recorded for that time, or someone opened the class and never submitted it. Faculty
 * see only classes that are theirs to mark. days: [{ date, weekday }], the semester's class days.
 */
function unsubmitted(p, semesterId, scope, days, { offeringId } = {}) {
  const semester = p.add(semesterId);
  let visible = 'TRUE';
  if (!scope.all) {
    const facultyId = p.add(scope.facultyId);
    visible = `(o.department_id = ANY(${p.add(scope.departmentIds)}::bigint[]) OR ((sl.faculty_id IS NULL OR sl.faculty_id = ${facultyId}) AND EXISTS (
      SELECT 1 FROM faculty_assignments fa WHERE fa.offering_id = o.id AND fa.faculty_id = ${facultyId}
        AND fa.start_date <= CURRENT_DATE AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE))))`;
  }
  const where = allOf([`o.semester_id = ${semester}`, `o.status = 'ACTIVE'`, visible, offeringId === undefined ? null : `o.id = ${p.add(offeringId)}`]);
  const dates = p.add(days.map((d) => d.date));
  const weekdays = p.add(days.map((d) => d.weekday));
  return `WITH due AS (
    SELECT NULL::bigint AS session_id, sl.id AS slot_id, o.id AS offering_id, day.date AS class_date, sl.start_time, sl.end_time, sl.faculty_id
    FROM unnest(${dates}::date[], ${weekdays}::int[]) AS day (date, weekday)
    JOIN timetable_slots sl ON sl.weekday = day.weekday AND sl.effective_from <= day.date AND (sl.effective_to IS NULL OR sl.effective_to > day.date)
    JOIN timetable t ON t.id = sl.timetable_id AND t.status = 'PUBLISHED' AND t.semester_id = ${semester}
    JOIN course_offerings o ON o.id = sl.offering_id AND o.finalized_at IS NOT NULL
    WHERE ${where} AND (day.date < CURRENT_DATE OR sl.end_time <= LOCALTIME)
      AND NOT EXISTS (SELECT 1 FROM attendance_sessions x WHERE x.offering_id = o.id AND x.class_date = day.date
        AND x.start_time < sl.end_time AND x.end_time > sl.start_time)
      AND EXISTS (SELECT 1 FROM course_registrations r WHERE r.offering_id = o.id AND r.status IN ('ACTIVE','WITHDRAWN')
        AND r.effective_from <= day.date AND (r.effective_to IS NULL OR r.effective_to > day.date))
    UNION ALL
    SELECT s.id, s.slot_id, o.id, s.class_date, s.start_time, s.end_time, sl.faculty_id
    FROM attendance_sessions s JOIN course_offerings o ON o.id = s.offering_id LEFT JOIN timetable_slots sl ON sl.id = s.slot_id
    WHERE ${where} AND s.status = 'OPEN' AND (s.class_date < CURRENT_DATE OR s.end_time <= LOCALTIME))`;
}

async function listUnsubmitted(db, semesterId, scope, days, { offeringId, page, pageSize }) {
  const p = new Params();
  const ctes = `${unsubmitted(p, semesterId, scope, days, { offeringId })}, rows AS (
    SELECT due.session_id, due.slot_id, due.offering_id, due.class_date, to_char(due.start_time, 'HH24:MI') AS start_time,
      to_char(due.end_time, 'HH24:MI') AS end_time, c.code AS course_code, c.name AS course_name, o.section, d.code AS department_code,
      due.class_date < CURRENT_DATE - pol.backdate_limit_days AS needs_admin,
      ARRAY(SELECT u.full_name::text FROM faculty_assignments fa JOIN faculty f ON f.id = fa.faculty_id JOIN users u ON u.id = f.user_id
        WHERE fa.offering_id = o.id AND fa.start_date <= due.class_date AND (fa.end_date IS NULL OR fa.end_date > due.class_date)
          AND (due.faculty_id IS NULL OR due.faculty_id = fa.faculty_id) ORDER BY u.full_name) AS faculty_names
    FROM due JOIN course_offerings o ON o.id = due.offering_id JOIN courses c ON c.id = o.course_id
    JOIN departments d ON d.id = o.department_id JOIN attendance_policies pol ON pol.id = o.policy_id)`;
  return pageOfRows(db, ctes, { where: 'TRUE', orderBy: 'class_date DESC, start_time DESC, course_code, offering_id' }, p, { page, pageSize });
}

/** Map of offering id to the number of its classes without attendance. */
async function countUnsubmitted(db, semesterId, scope, days, filter) {
  const p = new Params();
  const ctes = unsubmitted(p, semesterId, scope, days, filter);
  const { rows } = await db.query(`${ctes} SELECT offering_id, count(*) AS n FROM due GROUP BY offering_id`, p.values);
  return new Map(rows.map((r) => [r.offering_id, r.n]));
}

/**
 * Submission by faculty member, for the offerings in scope. A class without attendance counts for
 * whoever the timetable names, or else for everyone assigned on that date.
 */
async function listFaculty(db, semesterId, scope, days, { q, page, pageSize }) {
  const p = new Params();
  const due = unsubmitted(p, semesterId, scope, days);
  const where = allOf([`o.semester_id = ${p.add(semesterId)}`, `o.status = 'ACTIVE'`, offeringScope(p, scope)]);
  const ctes = `${due},
    teaching AS MATERIALIZED (SELECT DISTINCT fa.faculty_id, fa.offering_id FROM faculty_assignments fa JOIN course_offerings o ON o.id = fa.offering_id WHERE ${where}),
    waiting AS (
      SELECT fa.faculty_id, count(DISTINCT (due.offering_id, due.class_date, due.start_time)) AS n FROM due JOIN faculty_assignments fa
        ON fa.offering_id = due.offering_id AND fa.start_date <= due.class_date AND (fa.end_date IS NULL OR fa.end_date > due.class_date)
        AND (due.faculty_id IS NULL OR due.faculty_id = fa.faculty_id) GROUP BY fa.faculty_id),
    submitted AS (
      SELECT s.submitted_by, count(*) AS n, max(s.submitted_at) AS last_at,
        count(*) FILTER (WHERE (s.submitted_at AT TIME ZONE 'Asia/Kolkata')::date > s.class_date) AS late
      FROM attendance_sessions s JOIN course_offerings o ON o.id = s.offering_id WHERE ${where} AND s.status = 'SUBMITTED' GROUP BY s.submitted_by),
    rows AS (
      SELECT f.id AS faculty_id, f.faculty_code, u.full_name, d.code AS department_code, count(*) AS courses,
        COALESCE(max(k.n), 0) AS submitted, COALESCE(max(k.late), 0) AS late, max(k.last_at) AS last_submitted_at, COALESCE(max(w.n), 0) AS unsubmitted
      FROM teaching te JOIN faculty f ON f.id = te.faculty_id JOIN users u ON u.id = f.user_id JOIN departments d ON d.id = f.department_id
      LEFT JOIN waiting w ON w.faculty_id = f.id LEFT JOIN submitted k ON k.submitted_by = f.user_id
      GROUP BY f.id, u.full_name, d.code)`;
  const search = searchCondition(p, ['full_name', 'faculty_code'], q) ?? 'TRUE';
  return pageOfRows(db, ctes, { where: search, orderBy: 'unsubmitted DESC, full_name, faculty_id' }, p, { page, pageSize });
}

// ---- One student, class by class

/** Submitted and cancelled classes a student was registered for, or has a record in, with any correction request. */
async function listHistory(db, studentId, scope, { offeringId, semesterId, from, to, statuses, page, pageSize }) {
  const p = new Params();
  const student = p.add(studentId);
  const when = (condition, value) => (value === undefined ? null : `${condition} ${p.add(value)}`);
  const where = allOf([
    `s.offering_id = ANY(ARRAY(SELECT offering_id FROM course_registrations WHERE student_id = ${student}))`, `s.status <> 'OPEN'`,
    `(a.id IS NOT NULL OR EXISTS (SELECT 1 FROM course_registrations r WHERE r.offering_id = s.offering_id AND r.student_id = ${student}
      AND r.status IN ('ACTIVE','WITHDRAWN') AND r.effective_from <= s.class_date AND (r.effective_to IS NULL OR r.effective_to > s.class_date)))`,
    offeringScope(p, scope), when('s.offering_id =', offeringId), semesterId === undefined ? null : inSemester(p, semesterId),
    ...between(p, { from, to }), statuses ? `s.status = 'SUBMITTED' AND a.status = ANY(${p.add(statuses)}::text[])` : null,
  ]);
  const ctes = `WITH rows AS (
    SELECT s.id AS session_id, s.offering_id, s.class_date, to_char(s.start_time, 'HH24:MI') AS start_time, to_char(s.end_time, 'HH24:MI') AS end_time,
      s.topic, ct.name AS class_type, c.code AS course_code, c.name AS course_name, o.section, a.status, ps.treatment,
      s.status = 'CANCELLED' AS is_cancelled, req.id AS request_id, req.status AS request_status,
      s.status = 'SUBMITTED' AND a.id IS NOT NULL AND req.id IS NULL AND sem.status <> 'CLOSED'
        AND now() <= s.submitted_at + make_interval(days => pol.correction_window_days::int) AS can_request
    FROM attendance_sessions s JOIN course_offerings o ON o.id = s.offering_id JOIN courses c ON c.id = o.course_id
    JOIN class_types ct ON ct.id = s.class_type_id JOIN semesters sem ON sem.id = o.semester_id
    JOIN attendance_policies pol ON pol.id = o.policy_id LEFT JOIN attendance_records a ON a.session_id = s.id AND a.student_id = ${student}
    LEFT JOIN LATERAL (SELECT q.id, q.status FROM attendance_requests q WHERE q.record_id = a.id AND q.status <> 'CANCELLED' ORDER BY q.id DESC LIMIT 1) req ON true
    LEFT JOIN ${TREATMENT} WHERE ${where})`;
  return pageOfRows(db, ctes, { where: 'TRUE', orderBy: 'class_date DESC, start_time DESC, session_id DESC' }, p, { page, pageSize });
}

// ---- Institute set-up

/** What is still missing before attendance can run everywhere: [{ code, count, examples: [{ id, label }] }]. */
async function setupGaps(db, instituteId, semesterId, hasStarted) {
  const offering = (condition) => `SELECT o.id, c.code || COALESCE(' (' || o.section || ')', '') AS label
    FROM course_offerings o JOIN courses c ON c.id = o.course_id WHERE o.semester_id = $2 AND o.status = 'ACTIVE' AND ${condition}`;
  const checks = {
    DEPARTMENT_WITHOUT_HOD: `SELECT d.id, d.code::text AS label FROM departments d WHERE d.institute_id = $1 AND d.is_active AND NOT EXISTS (
      SELECT 1 FROM hod_assignments h WHERE h.department_id = d.id AND h.start_date <= CURRENT_DATE AND (h.end_date IS NULL OR h.end_date > CURRENT_DATE))`,
    OFFERING_WITHOUT_FACULTY: offering(`NOT EXISTS (SELECT 1 FROM faculty_assignments fa WHERE fa.offering_id = o.id AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE))`),
    OFFERING_WITHOUT_STUDENTS: offering(`NOT EXISTS (SELECT 1 FROM course_registrations r WHERE r.offering_id = o.id AND r.status = 'ACTIVE')`),
    OFFERING_WITH_REQUESTS: offering(`EXISTS (SELECT 1 FROM course_registrations r WHERE r.offering_id = o.id AND r.status = 'PENDING')`),
    OFFERING_NOT_FINALIZED: offering('$3::boolean AND o.finalized_at IS NULL'),
    OFFERING_NOT_SCHEDULED: offering(`NOT EXISTS (SELECT 1 FROM timetable_slots sl JOIN timetable t ON t.id = sl.timetable_id
      WHERE sl.offering_id = o.id AND t.status = 'PUBLISHED' AND (sl.effective_to IS NULL OR sl.effective_to > CURRENT_DATE))`),
  };
  const { rows } = await db.query(Object.entries(checks).map(([code, sql]) =>
    `SELECT '${code}' AS code, count(*) AS count, COALESCE(array_to_json((array_agg(jsonb_build_object('id', id, 'label', label) ORDER BY label, id))[1:5]), '[]') AS examples
     FROM (${sql}) x`).join(' UNION ALL '),
  [instituteId, semesterId, hasStarted]);
  return rows.filter((r) => r.count > 0);
}

/** The semester of an offering the user may see, or null. */
async function semesterOfOffering(db, instituteId, offeringId, scope) {
  const p = new Params();
  const where = allOf([`y.institute_id = ${p.add(instituteId)}`, `o.id = ${p.add(offeringId)}`, offeringScope(p, scope)]);
  const { rows } = await db.query(`SELECT o.semester_id FROM course_offerings o JOIN semesters sem ON sem.id = o.semester_id
    JOIN academic_years y ON y.id = sem.academic_year_id WHERE ${where}`, p.values);
  return rows[0]?.semester_id ?? null;
}

async function countPeople(db, instituteId) {
  const { rows } = await db.query(
    `SELECT (SELECT count(*) FROM students s JOIN users u ON u.id = s.user_id WHERE s.institute_id = $1 AND u.status = 'ACTIVE') AS students,
       (SELECT count(*) FROM faculty f JOIN users u ON u.id = f.user_id WHERE f.institute_id = $1 AND u.status = 'ACTIVE') AS faculty`, [instituteId]);
  return rows[0];
}

module.exports = {
  STANDING, listEnrolments, countBelow, listCourses, allCourses, trend, listUnsubmitted, countUnsubmitted, listFaculty, listHistory, setupGaps, semesterOfOffering, countPeople,
};
