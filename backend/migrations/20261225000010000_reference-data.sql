-- Up Migration

INSERT INTO institutes (code, name) VALUES ('NIT', 'National Institute of Technology');

INSERT INTO roles (code, name) VALUES
  ('STUDENT', 'Student'),
  ('FACULTY', 'Faculty'),
  ('HOD',     'Head of Department'),
  ('ADMIN',   'Administrator');

-- Later phases add their own permissions with their features.
INSERT INTO permissions (code, description) VALUES
  ('departments.view',   'View departments'),
  ('departments.manage', 'Create, update and deactivate departments'),
  ('users.manage',       'Create accounts, change their status and roles, reset passwords'),
  ('roles.manage',       'Change what each role is allowed to do'),
  ('audit.view',         'View the audit log');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'ADMIN'
   OR (r.code IN ('HOD', 'FACULTY') AND p.code = 'departments.view');

INSERT INTO course_categories (code, name) VALUES
  ('CORE',                  'Core'),
  ('OPEN_ELECTIVE',         'Open elective'),
  ('PROFESSIONAL_ELECTIVE', 'Professional elective'),
  ('MINOR',                 'Minor'),
  ('HONORS',                'Honors'),
  ('NPTEL',                 'NPTEL'),
  ('OTHER',                 'Other');

INSERT INTO class_types (institute_id, code, name)
SELECT i.id, t.code, t.name
FROM institutes i
CROSS JOIN (VALUES ('THEORY', 'Theory'), ('LABORATORY', 'Laboratory'),
                   ('TUTORIAL', 'Tutorial'), ('SEMINAR', 'Seminar')) AS t (code, name);

INSERT INTO attendance_policies (institute_id, name, is_default)
SELECT id, 'Institute default', true FROM institutes;

INSERT INTO attendance_policy_statuses (policy_id, status, treatment)
SELECT p.id, s.status, s.treatment
FROM attendance_policies p
CROSS JOIN (VALUES ('PRESENT', 'ATTENDED'), ('ON_DUTY', 'ATTENDED'),
                   ('ABSENT', 'NOT_ATTENDED'), ('EXCUSED', 'EXCLUDED')) AS s (status, treatment);
