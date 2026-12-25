-- Up Migration

INSERT INTO permissions (code, description) VALUES
  ('policies.manage',   'Manage attendance policies'),
  ('attendance.view',   'View class sessions and their attendance'),
  ('attendance.mark',   'Record, correct, lock and cancel classes'),
  ('attendance.unlock', 'Unlock locked attendance');

-- attendance.mark alone is not enough: faculty must also be assigned to the offering.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  ('ADMIN',   ARRAY['policies.manage','attendance.view','attendance.mark','attendance.unlock']),
  ('HOD',     ARRAY['attendance.view']),
  ('FACULTY', ARRAY['attendance.view','attendance.mark'])
) AS g (role, codes)
JOIN roles r ON r.code = g.role
JOIN permissions p ON p.code = ANY (g.codes);
