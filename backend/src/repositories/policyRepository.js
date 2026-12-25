const { toEntity, toEntities } = require('../models/rowMapper');

const COLUMNS = {
  name: 'name', isActive: 'is_active', requiredPercent: 'required_percent', warningPercent: 'warning_percent',
  defaultMark: 'default_mark', backdateLimitDays: 'backdate_limit_days', lockAfterHours: 'lock_after_hours',
  minClassesForAlert: 'min_classes_for_alert', correctionWindowDays: 'correction_window_days', escalateAfterDays: 'escalate_after_days',
  allowDocuments: 'allow_documents', qrTtlSeconds: 'qr_ttl_seconds',
};
const SELECT = `SELECT p.id, p.is_default, ${Object.values(COLUMNS).map((c) => `p.${c}`).join(', ')},
  (SELECT count(*) FROM course_offerings o WHERE o.policy_id = p.id) AS offering_count,
  (SELECT jsonb_agg(jsonb_build_object('status', s.status, 'treatment', s.treatment, 'isEnabled', s.is_enabled)
     ORDER BY array_position(ARRAY['PRESENT','ABSENT','ON_DUTY','EXCUSED'], s.status::text))
   FROM attendance_policy_statuses s WHERE s.policy_id = p.id) AS statuses
  FROM attendance_policies p`;

const list = async (db, instituteId) => toEntities((await db.query(
  `${SELECT} WHERE p.institute_id = $1 ORDER BY p.is_default DESC, p.name`, [instituteId])).rows);

const findById = async (db, instituteId, id, { lock = false } = {}) => toEntity((await db.query(
  `${SELECT} WHERE p.institute_id = $1 AND p.id = $2 ${lock ? 'FOR UPDATE OF p' : ''}`, [instituteId, id])).rows[0]);

async function create(db, instituteId, values) {
  const fields = Object.keys(COLUMNS).filter((f) => values[f] !== undefined);
  const { rows } = await db.query(
    `INSERT INTO attendance_policies (institute_id, ${fields.map((f) => COLUMNS[f]).join(', ')})
     VALUES ($1, ${fields.map((f, i) => `$${i + 2}`).join(', ')}) RETURNING id`, [instituteId, ...fields.map((f) => values[f])]);
  return rows[0].id;
}

async function update(db, id, values) {
  const fields = Object.keys(COLUMNS).filter((f) => values[f] !== undefined);
  if (!fields.length) return;
  await db.query(`UPDATE attendance_policies SET ${fields.map((f, i) => `${COLUMNS[f]} = $${i + 2}`).join(', ')} WHERE id = $1`,
    [id, ...fields.map((f) => values[f])]);
}

const saveStatuses = (db, id, statuses) => db.query(
  `INSERT INTO attendance_policy_statuses (policy_id, status, treatment, is_enabled)
   SELECT $1, s.status, s.treatment, s."isEnabled"
   FROM jsonb_to_recordset($2::jsonb) AS s (status text, treatment text, "isEnabled" boolean)
   ON CONFLICT (policy_id, status) DO UPDATE SET treatment = EXCLUDED.treatment, is_enabled = EXCLUDED.is_enabled`,
  [id, JSON.stringify(statuses)]);

async function makeDefault(db, instituteId, id) {
  await db.query('UPDATE attendance_policies SET is_default = false WHERE institute_id = $1 AND is_default', [instituteId]);
  await db.query('UPDATE attendance_policies SET is_default = true WHERE id = $1', [id]);
}

const usedInClosedSemester = async (db, id) => (await db.query(
  `SELECT 1 FROM course_offerings o JOIN semesters s ON s.id = o.semester_id
   WHERE o.policy_id = $1 AND s.status = 'CLOSED' LIMIT 1`, [id])).rowCount > 0;

module.exports = { list, findById, create, update, saveStatuses, makeDefault, usedInClosedSemester };
