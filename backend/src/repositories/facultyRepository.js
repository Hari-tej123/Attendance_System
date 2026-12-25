async function create(db, { userId, instituteId, facultyCode, departmentId, designation }) {
  const { rows } = await db.query(
    `INSERT INTO faculty (user_id, institute_id, faculty_code, department_id, designation)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, instituteId, facultyCode, departmentId, designation]);
  return rows[0].id;
}

module.exports = { create };
