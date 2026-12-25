const record = (db, { instituteId, kind, fileName, status, totalRows, rowErrors, createdBy }) => db.query(
  `INSERT INTO import_jobs (institute_id, kind, file_name, status, total_rows, row_errors, created_by)
   VALUES ($1, $2, $3, $4, $5, $6, $7)`,
  [instituteId, kind, fileName, status, totalRows, JSON.stringify(rowErrors), createdBy]);

module.exports = { record };
