-- Up Migration

INSERT INTO permissions (code, description) VALUES
  ('departments.monitor', 'View attendance statistics of a department'),
  ('institute.monitor',   'View the institute overview and set-up gaps');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  ('ADMIN', ARRAY['departments.monitor','institute.monitor']),
  ('HOD',   ARRAY['departments.monitor'])
) AS g (role, codes)
JOIN roles r ON r.code = g.role
JOIN permissions p ON p.code = ANY (g.codes);
