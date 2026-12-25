-- Up Migration

CREATE TABLE course_categories (
  code varchar(25)  PRIMARY KEY CHECK (code IN
       ('CORE','OPEN_ELECTIVE','PROFESSIONAL_ELECTIVE','MINOR','HONORS','NPTEL','OTHER')),
  name varchar(100) NOT NULL
);

CREATE TABLE courses (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id  bigint       NOT NULL REFERENCES institutes(id),
  department_id bigint       NOT NULL REFERENCES departments(id),   -- owning department
  code          varchar(20)  NOT NULL CHECK (code = upper(code)),
  name          varchar(200) NOT NULL,
  credits       numeric(3,1) NOT NULL CHECK (credits >= 0),
  category      varchar(25)  NOT NULL REFERENCES course_categories(code),  -- default category
  description   text,
  is_active     boolean      NOT NULL DEFAULT true,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (institute_id, code)
);
CREATE INDEX ix_courses_department ON courses (department_id);

-- The academic year comes from the semester.
CREATE TABLE course_offerings (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id     bigint      NOT NULL REFERENCES courses(id),
  semester_id   bigint      NOT NULL REFERENCES semesters(id),
  department_id bigint      NOT NULL REFERENCES departments(id),    -- offering department: HOD scope
  batch_id      bigint      REFERENCES batches(id),                 -- label only, never a roster source
  section       varchar(10),                                        -- label only, never a roster source
  capacity      integer     NOT NULL CHECK (capacity > 0),
  registration_opens_at  timestamptz,                               -- NULL = use the semester's
  registration_closes_at timestamptz,
  requires_approval boolean NOT NULL DEFAULT false,
  delivery_mode varchar(10) NOT NULL DEFAULT 'OFFLINE' CHECK (delivery_mode IN ('OFFLINE','ONLINE','HYBRID')),
  policy_id     bigint      NOT NULL REFERENCES attendance_policies(id),
  status        varchar(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  finalized_at  timestamptz,
  finalized_by  bigint      REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (course_id, semester_id, department_id, batch_id, section),
  CHECK (registration_closes_at > registration_opens_at),
  CHECK ((finalized_at IS NULL) = (finalized_by IS NULL))
);
CREATE INDEX ix_offerings_semester_dept ON course_offerings (semester_id, department_id);

-- A student is eligible if any rule matches; within a rule every non-NULL column must match.
CREATE TABLE course_eligibility_rules (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offering_id   bigint      NOT NULL REFERENCES course_offerings(id),
  category      varchar(25) NOT NULL REFERENCES course_categories(code), -- how it counts for them
  department_id bigint      REFERENCES departments(id),
  programme_id  bigint      REFERENCES programmes(id),
  batch_id      bigint      REFERENCES batches(id),
  semester_no   smallint    CHECK (semester_no BETWEEN 1 AND 10),
  section       varchar(10),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_eligibility_offering ON course_eligibility_rules (offering_id);

CREATE TABLE faculty_assignments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offering_id bigint      NOT NULL REFERENCES course_offerings(id),
  faculty_id  bigint      NOT NULL REFERENCES faculty(id),
  start_date  date        NOT NULL,
  end_date    date,                              -- first day without access; set for a substitute
  assigned_by bigint      REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CONSTRAINT ex_assignment_no_overlap EXCLUDE USING gist
    (offering_id WITH =, faculty_id WITH =, daterange(start_date, end_date, '[)') WITH &&)
);
CREATE INDEX ix_assignments_faculty ON faculty_assignments (faculty_id, offering_id);

CREATE TABLE course_registrations (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id     bigint      NOT NULL REFERENCES students(id),
  offering_id    bigint      NOT NULL REFERENCES course_offerings(id),
  category       varchar(25) NOT NULL REFERENCES course_categories(code), -- as taken by this student
  status         varchar(10) NOT NULL CHECK (status IN ('PENDING','ACTIVE','REJECTED','CANCELLED','WITHDRAWN')),
  effective_from date,                           -- first class date on the roster
  effective_to   date,                           -- first class date off the roster
  source         varchar(10) NOT NULL CHECK (source IN ('SELF','BULK','ADMIN','IMPORT')),
  requested_by   bigint      NOT NULL REFERENCES users(id),
  decided_by     bigint      REFERENCES users(id),
  decided_at     timestamptz,
  decision_note  varchar(500),
  withdrawn_by   bigint      REFERENCES users(id),
  withdrawal_reason varchar(500),
  exception_reason  varchar(500),                -- set when changed outside the permitted period
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, student_id, offering_id),          -- target for the attendance_records foreign key
  CONSTRAINT ck_registration_dates CHECK (CASE status
    WHEN 'ACTIVE'    THEN effective_from IS NOT NULL AND effective_to IS NULL
    WHEN 'WITHDRAWN' THEN effective_from IS NOT NULL AND effective_to IS NOT NULL
                          AND effective_to >= effective_from AND withdrawal_reason IS NOT NULL
    ELSE effective_from IS NULL AND effective_to IS NULL END),
  -- A withdrawal followed by a new registration must not cover the same date twice.
  CONSTRAINT ex_registration_no_overlap EXCLUDE USING gist
    (student_id WITH =, offering_id WITH =, daterange(effective_from, effective_to, '[)') WITH &&)
    WHERE (status IN ('ACTIVE','WITHDRAWN'))
);
-- One live registration per student per offering (FR-030). A pending request counts as live.
CREATE UNIQUE INDEX ux_registration_live ON course_registrations (student_id, offering_id)
  WHERE status IN ('PENDING','ACTIVE');
CREATE INDEX ix_registrations_offering ON course_registrations (offering_id, status);
