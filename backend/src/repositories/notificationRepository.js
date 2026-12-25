const { Params, allOf, pagedQuery } = require('./sql');

/** items: [{ userId, type, title, body, link, dedupeKey, emailStatus }]. One already sent is skipped. */
const insertMany = (db, items) => db.query(
  `INSERT INTO notifications (user_id, type, title, body, link, dedupe_key, email_status)
   SELECT i."userId", i.type, i.title, i.body, i.link, i."dedupeKey", i."emailStatus"
   FROM jsonb_to_recordset($1::jsonb) AS i ("userId" bigint, type text, title text, body text, link text, "dedupeKey" text, "emailStatus" text)
   ON CONFLICT (dedupe_key) DO NOTHING`, [JSON.stringify(items)]);

async function list(db, userId, { unread, page, pageSize }) {
  const p = new Params();
  const where = allOf([`n.user_id = ${p.add(userId)}`, unread ? 'n.read_at IS NULL' : null]);
  return pagedQuery(db, {
    select: 'n.id, n.type, n.title, n.body, n.link, n.read_at, n.created_at', from: 'notifications n', where,
    orderBy: 'n.created_at DESC, n.id DESC', params: p, page, pageSize,
  });
}

const countUnread = async (db, userId) => (await db.query(
  'SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId])).rows[0].n;

/** Marks one of the user's notifications, or all of them. Returns how many exist, read or not. */
const markRead = async (db, userId, id = null) => (await db.query(
  `UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE user_id = $1 AND ($2::bigint IS NULL AND read_at IS NULL OR id = $2)`,
  [userId, id])).rowCount;

/** Emails waiting to be sent, locked so that two servers never send the same one. */
const claimEmails = async (db, limit) => (await db.query(
  `SELECT n.id, n.title, n.body, n.link, u.email, u.status = 'ACTIVE' AS "isActive" FROM notifications n JOIN users u ON u.id = n.user_id
   WHERE n.email_status = 'PENDING' ORDER BY n.created_at LIMIT $1 FOR UPDATE OF n SKIP LOCKED`, [limit])).rows;

const setEmailResult = (db, id, status) => db.query(
  'UPDATE notifications SET email_status = $2, email_attempts = email_attempts + 1 WHERE id = $1', [id, status]);

/** After a failure: tried again until maxAttempts. */
const setEmailFailed = (db, id, maxAttempts) => db.query(
  `UPDATE notifications SET email_attempts = email_attempts + 1,
     email_status = CASE WHEN email_attempts + 1 >= $2 THEN 'FAILED' ELSE 'PENDING' END WHERE id = $1`, [id, maxAttempts]);

// ---- Who to notify

const userIdsOfStudents = async (db, studentIds) => new Map((await db.query(
  'SELECT id, user_id FROM students WHERE id = ANY($1::bigint[])', [studentIds])).rows.map((r) => [r.id, r.user_id]));

const facultyOf = async (db, offeringId) => (await db.query(
  `SELECT f.user_id FROM faculty_assignments fa JOIN faculty f ON f.id = fa.faculty_id JOIN users u ON u.id = f.user_id AND u.status = 'ACTIVE'
   WHERE fa.offering_id = $1 AND fa.start_date <= CURRENT_DATE AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE)`, [offeringId])).rows.map((r) => r.user_id);

/** Those who decide escalated requests: the department's HOD, or administrators if the HOD teaches the course or there is none. */
async function escalationReviewers(db, offeringId) {
  const { rows } = await db.query(
    `SELECT f.user_id FROM course_offerings o JOIN hod_assignments h ON h.department_id = o.department_id
       AND h.start_date <= CURRENT_DATE AND (h.end_date IS NULL OR h.end_date > CURRENT_DATE)
     JOIN faculty f ON f.id = h.faculty_id JOIN users u ON u.id = f.user_id AND u.status = 'ACTIVE'
     WHERE o.id = $1 AND NOT EXISTS (SELECT 1 FROM faculty_assignments fa WHERE fa.offering_id = o.id AND fa.faculty_id = f.id
       AND fa.start_date <= CURRENT_DATE AND (fa.end_date IS NULL OR fa.end_date > CURRENT_DATE))`, [offeringId]);
  if (rows.length) return rows.map((r) => r.user_id);
  return (await db.query(
    `SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.code = 'ADMIN'
     WHERE u.status = 'ACTIVE' AND u.institute_id = (SELECT d.institute_id FROM course_offerings o JOIN departments d ON d.id = o.department_id WHERE o.id = $1)`,
    [offeringId])).rows.map((r) => r.id);
}

module.exports = {
  insertMany, list, countUnread, markRead, claimEmails, setEmailResult, setEmailFailed, userIdsOfStudents, facultyOf, escalationReviewers,
};
