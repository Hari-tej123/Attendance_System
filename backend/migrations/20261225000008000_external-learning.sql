-- Up Migration

CREATE TABLE external_courses (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id bigint       NOT NULL REFERENCES institutes(id),
  provider     varchar(100) NOT NULL DEFAULT 'NPTEL',
  code         varchar(50)  NOT NULL,
  title        varchar(300) NOT NULL,
  duration_weeks smallint   CHECK (duration_weeks > 0),
  created_at   timestamptz  NOT NULL DEFAULT now(),
  updated_at   timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (institute_id, provider, code)
);

CREATE TABLE external_course_enrollments (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  external_course_id bigint      NOT NULL REFERENCES external_courses(id),
  student_id         bigint      NOT NULL REFERENCES students(id),
  semester_id        bigint      NOT NULL REFERENCES semesters(id),
  status             varchar(10) NOT NULL DEFAULT 'ENROLLED' CHECK (status IN ('ENROLLED','COMPLETED','DROPPED')),
  created_by         bigint      NOT NULL REFERENCES users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (external_course_id, student_id, semester_id)
);
CREATE INDEX ix_ext_enrollments_student ON external_course_enrollments (student_id);

CREATE TABLE external_course_completions (
  enrollment_id  bigint       PRIMARY KEY REFERENCES external_course_enrollments(id),
  completed_on   date         NOT NULL,
  score          numeric(5,2) CHECK (score BETWEEN 0 AND 100),
  certificate_no varchar(100),
  recorded_by    bigint       NOT NULL REFERENCES users(id),
  created_at     timestamptz  NOT NULL DEFAULT now()
);
