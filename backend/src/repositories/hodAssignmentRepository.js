const { toEntity, toEntities } = require('../models/rowMapper');

const SELECT = `SELECT h.id, h.department_id, h.faculty_id, h.start_date, h.end_date, d.code AS department_code,
  d.name AS department_name, u.full_name AS faculty_name, f.user_id
  FROM hod_assignments h JOIN departments d ON d.id = h.department_id
  JOIN faculty f ON f.id = h.faculty_id JOIN users u ON u.id = f.user_id`;

async function create(db, { departmentId, facultyId, startDate, assignedBy }) {
  const { rows } = await db.query(
    `INSERT INTO hod_assignments (department_id, faculty_id, start_date, assigned_by)
     VALUES ($1, $2, $3, $4) RETURNING id`, [departmentId, facultyId, startDate, assignedBy]);
  return rows[0].id;
}

const list = async (db, instituteId) => toEntities((await db.query(
  `${SELECT} WHERE d.institute_id = $1 ORDER BY d.code, h.start_date DESC, h.id DESC`, [instituteId])).rows);

const findById = async (db, instituteId, id) => toEntity((await db.query(
  `${SELECT} WHERE d.institute_id = $1 AND h.id = $2 FOR UPDATE OF h`, [instituteId, id])).rows[0]);

/** The assignment with no end date, if any. */
const findOpen = async (db, departmentId) => toEntity((await db.query(
  `${SELECT} WHERE h.department_id = $1 AND h.end_date IS NULL FOR UPDATE OF h`, [departmentId])).rows[0]);

const end = (db, id, endDate) => db.query('UPDATE hod_assignments SET end_date = $2 WHERE id = $1', [id, endDate]);

const hasOtherOpen = async (db, facultyId, exceptId, today) => (await db.query(
  'SELECT 1 FROM hod_assignments WHERE faculty_id = $1 AND id <> $2 AND (end_date IS NULL OR end_date > $3)',
  [facultyId, exceptId, today])).rowCount > 0;

async function currentDepartmentIds(db, userId, today) {
  const { rows } = await db.query(
    `SELECT h.department_id FROM hod_assignments h JOIN faculty f ON f.id = h.faculty_id
     WHERE f.user_id = $1 AND h.start_date <= $2 AND (h.end_date IS NULL OR h.end_date > $2)`, [userId, today]);
  return rows.map((r) => r.department_id);
}

module.exports = { create, list, findById, findOpen, end, hasOtherOpen, currentDepartmentIds };
