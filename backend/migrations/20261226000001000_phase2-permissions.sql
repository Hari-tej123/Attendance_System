-- Up Migration

INSERT INTO permissions (code, description) VALUES
  ('academics.view',       'View programmes, batches, semesters and the calendar'),
  ('academics.manage',     'Manage programmes, batches, semesters, calendar and rooms'),
  ('students.view',        'View student profiles'),
  ('students.manage',      'Create, update and import students'),
  ('faculty.view',         'View faculty profiles'),
  ('faculty.manage',       'Create, update and import faculty, and assign HODs'),
  ('courses.view',         'View courses'),
  ('courses.manage',       'Manage courses, offerings, eligibility and faculty assignments'),
  ('offerings.view',       'View course offerings'),
  ('registrations.view',   'View course registrations'),
  ('registrations.manage', 'Register, withdraw, import and finalise'),
  ('registrations.decide', 'Approve or reject registration requests'),
  ('timetable.view',       'View department timetables'),
  ('timetable.manage',     'Create, change and publish timetables'),
  ('external.manage',      'Manage external course records'),
  ('student.self',         'Use the student portal'),
  ('faculty.self',         'Use the faculty portal');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  ('ADMIN',   ARRAY['academics.view','academics.manage','students.view','students.manage','faculty.view',
                    'faculty.manage','courses.view','courses.manage','offerings.view','registrations.view',
                    'registrations.manage','registrations.decide','timetable.view','timetable.manage','external.manage']),
  ('HOD',     ARRAY['academics.view','students.view','faculty.view','courses.view','offerings.view',
                    'registrations.view','timetable.view']),
  ('FACULTY', ARRAY['academics.view','courses.view','offerings.view','registrations.view',
                    'registrations.decide','faculty.self']),
  ('STUDENT', ARRAY['student.self'])
) AS g (role, codes)
JOIN roles r ON r.code = g.role
JOIN permissions p ON p.code = ANY (g.codes);
