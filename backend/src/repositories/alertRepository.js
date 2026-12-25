/** Active offerings of running semesters, for the nightly check. */
const listOfferings = async (db) => (await db.query(
  `SELECT o.id FROM course_offerings o JOIN semesters s ON s.id = o.semester_id
   WHERE o.status = 'ACTIVE' AND s.status = 'ACTIVE' ORDER BY o.id`)).rows.map((r) => r.id);

const findOffering = async (db, id) => (await db.query(
  `SELECT o.id AS "offeringId", o.semester_id AS "semesterId", c.code AS "courseCode", c.name AS "courseName",
     p.required_percent AS "requiredPercent", p.min_classes_for_alert AS "minClasses"
   FROM course_offerings o JOIN courses c ON c.id = o.course_id JOIN attendance_policies p ON p.id = o.policy_id
   JOIN semesters s ON s.id = o.semester_id WHERE o.id = $1 AND o.status = 'ACTIVE' AND s.status <> 'CLOSED'`, [id])).rows[0] ?? null;

/** Closes alerts of a level for everyone in the offering who is not in studentIds. */
const clearExcept = (db, offeringId, level, studentIds) => db.query(
  `UPDATE low_attendance_alerts SET cleared_at = now()
   WHERE offering_id = $1 AND level = $2 AND cleared_at IS NULL AND student_id <> ALL($3::bigint[])`, [offeringId, level, studentIds]);

/** Opens alerts that are not open yet, and returns only those. */
const open = async (db, offeringId, level, studentIds) => (await db.query(
  `INSERT INTO low_attendance_alerts (student_id, offering_id, level) SELECT s, $1, $2 FROM unnest($3::bigint[]) s
   ON CONFLICT (student_id, offering_id, level) WHERE cleared_at IS NULL DO NOTHING
   RETURNING id, student_id AS "studentId", level`, [offeringId, level, studentIds])).rows;

module.exports = { listOfferings, findOffering, clearExcept, open };
