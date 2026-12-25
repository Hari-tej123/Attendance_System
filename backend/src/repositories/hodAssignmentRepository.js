async function create(db, { departmentId, facultyId, startDate, assignedBy }) {
  const { rows } = await db.query(
    `INSERT INTO hod_assignments (department_id, faculty_id, start_date, assigned_by)
     VALUES ($1, $2, $3, $4) RETURNING id`, [departmentId, facultyId, startDate, assignedBy]);
  return rows[0].id;
}

module.exports = { create };
