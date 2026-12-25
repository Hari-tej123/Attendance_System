-- Up Migration

CREATE TABLE classrooms (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id bigint      NOT NULL REFERENCES institutes(id),
  code         varchar(30) NOT NULL,
  building     varchar(100),
  capacity     integer     CHECK (capacity > 0),
  is_active    boolean     NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institute_id, code)
);

CREATE TABLE class_types (                       -- seeded: THEORY, LABORATORY, TUTORIAL, SEMINAR
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id bigint       NOT NULL REFERENCES institutes(id),
  code         varchar(20)  NOT NULL,
  name         varchar(100) NOT NULL,
  is_active    boolean      NOT NULL DEFAULT true,
  UNIQUE (institute_id, code)
);

CREATE TABLE timetable (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  semester_id   bigint       NOT NULL REFERENCES semesters(id),
  department_id bigint       NOT NULL REFERENCES departments(id),
  status        varchar(10)  NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED')),
  published_at  timestamptz,
  published_by  bigint       REFERENCES users(id),
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (semester_id, department_id)
);

CREATE TABLE timetable_slots (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  timetable_id   bigint      NOT NULL REFERENCES timetable(id),
  offering_id    bigint      NOT NULL REFERENCES course_offerings(id),
  class_type_id  bigint      NOT NULL REFERENCES class_types(id),
  classroom_id   bigint      REFERENCES classrooms(id),
  faculty_id     bigint      REFERENCES faculty(id),   -- NULL = every assigned faculty member
  weekday        smallint    NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_time     time        NOT NULL,
  end_time       time        NOT NULL,
  effective_from date        NOT NULL,
  effective_to   date,                                 -- first date it no longer runs
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (end_time > start_time),
  CHECK (effective_to >= effective_from)
);
CREATE INDEX ix_slots_timetable ON timetable_slots (timetable_id);
CREATE INDEX ix_slots_offering  ON timetable_slots (offering_id);
CREATE INDEX ix_slots_room      ON timetable_slots (classroom_id, weekday);
CREATE INDEX ix_slots_faculty   ON timetable_slots (faculty_id, weekday);
