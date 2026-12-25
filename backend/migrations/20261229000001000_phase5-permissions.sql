-- Up Migration

INSERT INTO permissions (code, description) VALUES
  ('requests.review', 'Review attendance correction requests'),
  ('reports.view',    'View and export attendance reports');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r JOIN permissions p ON p.code IN ('requests.review','reports.view')
WHERE r.code IN ('ADMIN','HOD','FACULTY');
