-- Up Migration

-- A student's pages look up all their registrations, also withdrawn ones.
CREATE INDEX ix_registrations_student ON course_registrations (student_id, offering_id);
