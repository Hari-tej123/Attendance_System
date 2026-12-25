# CampusAttend: PostgreSQL schema

Design document for approval. After approval, the migrations in `backend/migrations/` are the
source of truth and this file is kept in step with them. Requires PostgreSQL 15+ (target: 18).

The SQL blocks below run top to bottom as one script on an empty database.

## 1. Conventions

- Keys are `bigint GENERATED ALWAYS AS IDENTITY`. Table names follow SRS 5.1.
- Instants are `timestamptz` (UTC). Class dates and times are `date` and `time`, always meaning
  Asia/Kolkata.
- Percentages are whole numbers (`smallint`). Attendance percentages are never stored; they are
  computed from records.
- Foreign keys use the default `NO ACTION`: nothing referenced can be deleted. Users, courses,
  departments and so on are deactivated, never deleted.
- Fixed value sets use `CHECK`. Sets an admin can extend use tables (`class_types`).
- `institute_id` sits on tables that own a uniqueness rule or are an entry point for queries.
  Other tables reach the institute through their parent.
- "Semester" has two meanings in the SRS. `semester_id` is a calendar term (Odd 2026-27);
  `semester_no` is a student's stage (1 to 10).

## 2. Tables

**[+]** marks tables that are not in SRS 5.1.

| Area | Tables |
|---|---|
| Structure | institutes, departments, programmes, batches, academic_years, semesters, academic_calendar |
| Users | users, roles, permissions, **[+]** user_roles, **[+]** role_permissions, **[+]** refresh_tokens, students, faculty, **[+]** hod_assignments |
| Courses | course_categories, courses, course_offerings, **[+]** course_eligibility_rules, faculty_assignments, course_registrations |
| Timetable | classrooms, **[+]** class_types, timetable, timetable_slots |
| Attendance | attendance_policies, **[+]** attendance_policy_statuses, attendance_sessions, attendance_records, attendance_requests, attendance_request_history, **[+]** attendance_request_documents, **[+]** qr_tokens, **[+]** qr_claims |
| Notifications, audit | notifications, **[+]** low_attendance_alerts, audit_logs, **[+]** import_jobs |
| External learning | external_courses, external_course_enrollments, external_course_completions |

## 3. DDL

### 3.1 Extensions and institute structure

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- needed by the registration overlap constraint

CREATE TABLE institutes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        varchar(20)  NOT NULL UNIQUE,
  name        varchar(200) NOT NULL,
  timezone    varchar(50)  NOT NULL DEFAULT 'Asia/Kolkata',
  roll_number_pattern varchar(200),            -- regex for SRS 12 item 1; NULL = basic check only
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE departments (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id bigint       NOT NULL REFERENCES institutes(id),
  code         varchar(20)  NOT NULL,
  name         varchar(200) NOT NULL,
  is_active    boolean      NOT NULL DEFAULT true,
  created_at   timestamptz  NOT NULL DEFAULT now(),
  updated_at   timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (institute_id, code)
);

CREATE TABLE programmes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  department_id bigint       NOT NULL REFERENCES departments(id),
  code          varchar(20)  NOT NULL,
  name          varchar(200) NOT NULL,          -- e.g. B.Tech Computer Science
  duration_semesters smallint NOT NULL CHECK (duration_semesters BETWEEN 1 AND 10),
  is_active     boolean      NOT NULL DEFAULT true,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (department_id, code)
);

CREATE TABLE batches (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  programme_id   bigint      NOT NULL REFERENCES programmes(id),
  admission_year smallint    NOT NULL CHECK (admission_year BETWEEN 2000 AND 2100),
  name           varchar(100) NOT NULL,
  is_active      boolean     NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (programme_id, admission_year)
);

CREATE TABLE academic_years (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id bigint      NOT NULL REFERENCES institutes(id),
  name         varchar(20) NOT NULL,            -- 2026-2027
  start_date   date        NOT NULL,
  end_date     date        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institute_id, name),
  CHECK (end_date > start_date)
);

CREATE TABLE semesters (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academic_year_id bigint      NOT NULL REFERENCES academic_years(id),
  term             varchar(10) NOT NULL CHECK (term IN ('ODD','EVEN')),
  start_date       date        NOT NULL,
  end_date         date        NOT NULL,
  registration_opens_at  timestamptz,
  registration_closes_at timestamptz,
  working_weekdays smallint[]  NOT NULL DEFAULT '{1,2,3,4,5}',   -- ISO weekday, 1 = Monday
  status           varchar(10) NOT NULL DEFAULT 'PLANNED'
                   CHECK (status IN ('PLANNED','ACTIVE','CLOSED')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (academic_year_id, term),
  CHECK (end_date > start_date),
  CHECK (registration_closes_at > registration_opens_at),
  CHECK (working_weekdays <@ '{1,2,3,4,5,6,7}'::smallint[] AND cardinality(working_weekdays) > 0)
);

-- Exceptions to the normal week. Semester dates and deadlines live on semesters.
CREATE TABLE academic_calendar (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  semester_id     bigint       NOT NULL REFERENCES semesters(id),
  event_type      varchar(20)  NOT NULL CHECK (event_type IN ('HOLIDAY','WORKING_DAY','EXAM_PERIOD')),
  title           varchar(200) NOT NULL,
  start_date      date         NOT NULL,
  end_date        date         NOT NULL,
  follows_weekday smallint     CHECK (follows_weekday BETWEEN 1 AND 7), -- Saturday run as a Monday
  created_at      timestamptz  NOT NULL DEFAULT now(),
  updated_at      timestamptz  NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (follows_weekday IS NULL OR event_type = 'WORKING_DAY')
);
CREATE INDEX ix_calendar_semester_dates ON academic_calendar (semester_id, start_date, end_date);
```

### 3.2 Users, roles and people

```sql
CREATE TABLE users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id  bigint       NOT NULL REFERENCES institutes(id),
  email         varchar(254) NOT NULL CHECK (email = lower(email)),
  full_name     varchar(200) NOT NULL,
  password_hash varchar(100) NOT NULL,
  must_change_password boolean NOT NULL DEFAULT true,
  status        varchar(10)  NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  last_login_at timestamptz,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (email)                                 -- login identifier, so unique across institutes
);
CREATE INDEX ix_users_institute_name ON users (institute_id, full_name);

CREATE TABLE roles (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(20)  NOT NULL UNIQUE CHECK (code IN ('STUDENT','FACULTY','HOD','ADMIN')),
  name varchar(100) NOT NULL
);

CREATE TABLE permissions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        varchar(100) NOT NULL UNIQUE,      -- e.g. attendance.mark, registrations.finalize
  description varchar(300) NOT NULL
);

CREATE TABLE role_permissions (
  role_id       bigint NOT NULL REFERENCES roles(id),
  permission_id bigint NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE user_roles (
  user_id    bigint NOT NULL REFERENCES users(id),
  role_id    bigint NOT NULL REFERENCES roles(id),
  granted_by bigint REFERENCES users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX ix_user_roles_role ON user_roles (role_id);

CREATE TABLE refresh_tokens (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     bigint      NOT NULL REFERENCES users(id),
  family_id   uuid        NOT NULL,              -- one login; reuse of an old token revokes all of it
  token_hash  char(64)    NOT NULL UNIQUE,       -- SHA-256 hex of a 256-bit random token
  expires_at  timestamptz NOT NULL,
  rotated_at  timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_refresh_tokens_family  ON refresh_tokens (family_id);
CREATE INDEX ix_refresh_tokens_user    ON refresh_tokens (user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_refresh_tokens_expires ON refresh_tokens (expires_at);

-- Programme and department come from the batch, so they cannot disagree with it.
CREATE TABLE students (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,   -- the SRS "Student ID"
  user_id      bigint      NOT NULL UNIQUE REFERENCES users(id),
  institute_id bigint      NOT NULL REFERENCES institutes(id),
  roll_number  varchar(30) NOT NULL CHECK (roll_number = upper(roll_number)),
  batch_id     bigint      NOT NULL REFERENCES batches(id),
  current_semester_no smallint NOT NULL CHECK (current_semester_no BETWEEN 1 AND 10),
  section      varchar(10),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institute_id, roll_number)
);
CREATE INDEX ix_students_batch ON students (batch_id, current_semester_no, section);

CREATE TABLE faculty (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       bigint       NOT NULL UNIQUE REFERENCES users(id),
  institute_id  bigint       NOT NULL REFERENCES institutes(id),
  faculty_code  varchar(30)  NOT NULL CHECK (faculty_code = upper(faculty_code)),
  department_id bigint       NOT NULL REFERENCES departments(id),
  designation   varchar(100) NOT NULL,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (institute_id, faculty_code)
);
CREATE INDEX ix_faculty_department ON faculty (department_id);

CREATE TABLE hod_assignments (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  department_id bigint      NOT NULL REFERENCES departments(id),
  faculty_id    bigint      NOT NULL REFERENCES faculty(id),
  start_date    date        NOT NULL,
  end_date      date,                            -- first day no longer HOD; NULL = current
  assigned_by   bigint      REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CONSTRAINT ex_one_hod_per_department EXCLUDE USING gist
    (department_id WITH =, daterange(start_date, end_date, '[)') WITH &&)
);
CREATE INDEX ix_hod_assignments_faculty ON hod_assignments (faculty_id);
```

### 3.3 Policies

```sql
CREATE TABLE attendance_policies (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id bigint       NOT NULL REFERENCES institutes(id),
  name         varchar(100) NOT NULL,
  is_default   boolean      NOT NULL DEFAULT false,
  is_active    boolean      NOT NULL DEFAULT true,
  required_percent smallint NOT NULL DEFAULT 75 CHECK (required_percent BETWEEN 1 AND 100),
  warning_percent  smallint NOT NULL DEFAULT 80 CHECK (warning_percent BETWEEN 1 AND 100),
  min_classes_for_alert  smallint NOT NULL DEFAULT 5  CHECK (min_classes_for_alert >= 1),
  default_mark           varchar(10) NOT NULL DEFAULT 'PRESENT' CHECK (default_mark IN ('PRESENT','ABSENT')),
  backdate_limit_days    smallint NOT NULL DEFAULT 7  CHECK (backdate_limit_days >= 0),
  lock_after_hours       integer  DEFAULT 168 CHECK (lock_after_hours > 0),  -- NULL = no auto lock
  correction_window_days smallint NOT NULL DEFAULT 7  CHECK (correction_window_days >= 0),
  escalate_after_days    smallint NOT NULL DEFAULT 3  CHECK (escalate_after_days >= 1),
  allow_documents        boolean  NOT NULL DEFAULT true,
  qr_ttl_seconds         integer  NOT NULL DEFAULT 60 CHECK (qr_ttl_seconds BETWEEN 15 AND 900),
  created_at   timestamptz  NOT NULL DEFAULT now(),
  updated_at   timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (institute_id, name),
  CHECK (warning_percent >= required_percent)
);
CREATE UNIQUE INDEX ux_policy_default ON attendance_policies (institute_id) WHERE is_default;

-- Which statuses a policy allows and what each does to the percentage (FR-045, BR-007).
CREATE TABLE attendance_policy_statuses (
  policy_id  bigint      NOT NULL REFERENCES attendance_policies(id),
  status     varchar(10) NOT NULL CHECK (status IN ('PRESENT','ABSENT','ON_DUTY','EXCUSED')),
  treatment  varchar(15) NOT NULL CHECK (treatment IN ('ATTENDED','NOT_ATTENDED','EXCLUDED')),
  is_enabled boolean     NOT NULL DEFAULT true,
  PRIMARY KEY (policy_id, status),
  CHECK (status <> 'PRESENT' OR (treatment = 'ATTENDED'     AND is_enabled)),
  CHECK (status <> 'ABSENT'  OR (treatment = 'NOT_ATTENDED' AND is_enabled))
);
```

### 3.4 Courses, offerings and registrations

```sql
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
CREATE INDEX ix_registrations_student ON course_registrations (student_id, offering_id); -- also withdrawn ones
```

### 3.5 Timetable

```sql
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
```

### 3.6 Attendance

```sql
CREATE TABLE attendance_sessions (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offering_id   bigint      NOT NULL REFERENCES course_offerings(id),
  slot_id       bigint      REFERENCES timetable_slots(id),   -- NULL = extra class
  class_type_id bigint      NOT NULL REFERENCES class_types(id),
  class_date    date        NOT NULL,
  start_time    time        NOT NULL,
  end_time      time        NOT NULL,
  topic         varchar(300),
  status        varchar(10) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SUBMITTED','CANCELLED')),
  created_by    bigint      NOT NULL REFERENCES users(id),
  submitted_by  bigint      REFERENCES users(id),
  submitted_at  timestamptz,
  auto_lock_at  timestamptz,                     -- set at submission from the policy
  locked_at     timestamptz,                     -- set by a manual lock
  locked_by     bigint      REFERENCES users(id),
  cancelled_by  bigint      REFERENCES users(id),
  cancelled_at  timestamptz,
  cancel_reason varchar(500),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, offering_id),                      -- target for the attendance_records foreign key
  CHECK (end_time > start_time),
  CHECK (status <> 'SUBMITTED' OR (submitted_by IS NOT NULL AND submitted_at IS NOT NULL)),
  CHECK (status <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL
                                   AND btrim(cancel_reason) <> '' AND cancel_reason IS NOT NULL))
);
CREATE UNIQUE INDEX ux_session_slot ON attendance_sessions (offering_id, class_date, start_time)
  WHERE status <> 'CANCELLED';
CREATE INDEX ix_sessions_date ON attendance_sessions (class_date);

CREATE TABLE attendance_records (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id      bigint      NOT NULL,
  offering_id     bigint      NOT NULL,          -- copied so both foreign keys below can use it
  student_id      bigint      NOT NULL,
  registration_id bigint      NOT NULL,
  status          varchar(10) NOT NULL CHECK (status IN ('PRESENT','ABSENT','ON_DUTY','EXCUSED')),
  marked_by       bigint      NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_record_session_student UNIQUE (session_id, student_id),   -- BR-006
  UNIQUE (id, student_id),                       -- target for the attendance_requests foreign key
  FOREIGN KEY (session_id, offering_id) REFERENCES attendance_sessions (id, offering_id),
  -- The student must hold a registration for this very offering (FR-055).
  FOREIGN KEY (registration_id, student_id, offering_id)
    REFERENCES course_registrations (id, student_id, offering_id)
);
CREATE INDEX ix_records_student  ON attendance_records (student_id, offering_id) INCLUDE (session_id, status);
CREATE INDEX ix_records_offering ON attendance_records (offering_id, student_id) INCLUDE (session_id, status);
CREATE INDEX ix_records_registration ON attendance_records (registration_id);

CREATE TABLE attendance_requests (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id        bigint       NOT NULL,        -- gives the session and the course
  student_id       bigint       NOT NULL,
  existing_status  varchar(10)  NOT NULL CHECK (existing_status IN ('PRESENT','ABSENT','ON_DUTY','EXCUSED')),
  requested_status varchar(10)  NOT NULL CHECK (requested_status IN ('PRESENT','ABSENT','ON_DUTY','EXCUSED')),
  reason           varchar(1000) NOT NULL CHECK (btrim(reason) <> ''),
  status           varchar(10)  NOT NULL DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING','ESCALATED','APPROVED','REJECTED','CANCELLED')),
  escalated_at     timestamptz,                  -- stays set, so a request escalates only once
  decided_by       bigint       REFERENCES users(id),
  decided_at       timestamptz,
  decision_note    varchar(1000),
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  FOREIGN KEY (record_id, student_id) REFERENCES attendance_records (id, student_id),
  CHECK (requested_status <> existing_status),
  CHECK (status <> 'ESCALATED' OR escalated_at IS NOT NULL),
  CHECK (status NOT IN ('APPROVED','REJECTED')
         OR (decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_note IS NOT NULL))
);
CREATE UNIQUE INDEX ux_request_open ON attendance_requests (record_id) WHERE status IN ('PENDING','ESCALATED');
CREATE INDEX ix_requests_student ON attendance_requests (student_id, created_at DESC);
CREATE INDEX ix_requests_queue   ON attendance_requests (status, created_at) WHERE status IN ('PENDING','ESCALATED');

CREATE TABLE attendance_request_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  bigint      NOT NULL REFERENCES attendance_requests(id),
  from_status varchar(10),
  to_status   varchar(10) NOT NULL,
  actor_id    bigint      REFERENCES users(id),  -- NULL = automatic escalation
  note        varchar(1000),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_request_history ON attendance_request_history (request_id, created_at);

CREATE TABLE attendance_request_documents (
  request_id   bigint       PRIMARY KEY REFERENCES attendance_requests(id),
  file_name    varchar(255) NOT NULL,
  content_type varchar(50)  NOT NULL CHECK (content_type IN ('application/pdf','image/jpeg','image/png')),
  content      bytea        NOT NULL CHECK (octet_length(content) <= 2097152),
  created_at   timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE qr_tokens (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id bigint      NOT NULL REFERENCES attendance_sessions(id),
  token_hash char(64)    NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by bigint      NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_qr_tokens_session ON qr_tokens (session_id);

-- A claim never writes attendance. Faculty review claims, then submit the session as usual.
CREATE TABLE qr_claims (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id  bigint      NOT NULL REFERENCES attendance_sessions(id),
  student_id  bigint      NOT NULL REFERENCES students(id),
  qr_token_id bigint      NOT NULL REFERENCES qr_tokens(id),
  claimed_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, student_id)                -- FR-096
);
```

### 3.7 Notifications, audit and imports

```sql
CREATE TABLE notifications (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      bigint        NOT NULL REFERENCES users(id),
  type         varchar(40)   NOT NULL,
  title        varchar(200)  NOT NULL,
  body         varchar(1000) NOT NULL,
  link         varchar(300),
  dedupe_key   varchar(200)  UNIQUE,             -- makes retries and job reruns safe
  read_at      timestamptz,
  email_status varchar(10)   NOT NULL DEFAULT 'NONE' CHECK (email_status IN ('NONE','PENDING','SENT','FAILED')),
  email_attempts smallint    NOT NULL DEFAULT 0,
  created_at   timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX ix_notifications_user   ON notifications (user_id, created_at DESC);
CREATE INDEX ix_notifications_unread ON notifications (user_id) WHERE read_at IS NULL;
CREATE INDEX ix_notifications_email  ON notifications (created_at) WHERE email_status = 'PENDING';

-- Remembers that a student is already below a level, so each drop notifies once.
CREATE TABLE low_attendance_alerts (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id   bigint      NOT NULL REFERENCES students(id),
  offering_id  bigint      NOT NULL REFERENCES course_offerings(id),
  level        varchar(10) NOT NULL CHECK (level IN ('WARNING','CRITICAL')),
  triggered_at timestamptz NOT NULL DEFAULT now(),
  cleared_at   timestamptz
);
CREATE UNIQUE INDEX ux_alert_open ON low_attendance_alerts (student_id, offering_id, level)
  WHERE cleared_at IS NULL;

CREATE TABLE audit_logs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id bigint       NOT NULL REFERENCES institutes(id),
  actor_id     bigint       REFERENCES users(id),        -- NULL = system job
  action       varchar(60)  NOT NULL,                    -- e.g. ATTENDANCE_RECORD_UPDATED
  entity_type  varchar(40)  NOT NULL,
  entity_id    bigint,
  old_value    jsonb,
  new_value    jsonb,
  reason       varchar(1000),
  request_id   uuid,
  ip_address   inet,
  created_at   timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_attendance_change_complete CHECK (
    action NOT IN ('ATTENDANCE_RECORD_UPDATED','ATTENDANCE_RECORD_ADDED')
    OR (actor_id IS NOT NULL AND new_value IS NOT NULL AND reason IS NOT NULL AND btrim(reason) <> ''
        AND (action = 'ATTENDANCE_RECORD_ADDED' OR old_value IS NOT NULL)))
);
CREATE INDEX ix_audit_entity ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX ix_audit_actor  ON audit_logs (actor_id, created_at DESC);
CREATE INDEX ix_audit_time   ON audit_logs (institute_id, created_at DESC);

CREATE TABLE import_jobs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institute_id bigint      NOT NULL REFERENCES institutes(id),
  kind        varchar(20)  NOT NULL CHECK (kind IN ('STUDENTS','FACULTY','REGISTRATIONS')),
  file_name   varchar(255) NOT NULL,
  status      varchar(10)  NOT NULL CHECK (status IN ('INVALID','IMPORTED')),
  total_rows  integer      NOT NULL,
  row_errors  jsonb        NOT NULL DEFAULT '[]',        -- [{ row, field, code, message }]
  created_by  bigint       NOT NULL REFERENCES users(id),
  created_at  timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX ix_import_jobs_time ON import_jobs (institute_id, created_at DESC);
```

### 3.8 External learning (FR-027)

```sql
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
```

### 3.9 Triggers

```sql
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns
           WHERE table_schema = current_schema() AND column_name = 'updated_at'
  LOOP
    EXECUTE format('CREATE TRIGGER trg_updated_at BEFORE UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t);
  END LOOP;
END $$;

-- History tables are append-only.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;

CREATE TRIGGER trg_audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_request_history_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON attendance_request_history
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
-- Attendance records can be corrected but never deleted.
CREATE TRIGGER trg_records_no_delete BEFORE DELETE ON attendance_records
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
```

Tests reset the database by dropping and recreating the schema, or by rolling back, because
these triggers also stop test clean-up.

## 4. How the core rules are enforced

| Rule | Database | Service |
|---|---|---|
| Roster from registrations only | Records need a registration for the same offering (composite foreign key) | Roster query below. Batch, section and department are never used |
| One record per student per session | `uq_record_session_student` | Second submission returns 409 |
| One live registration | `ux_registration_live`, `ex_registration_no_overlap` | Mapped to a clear 409 |
| Capacity | None: needs a count across rows | Locks the offering row, counts PENDING + ACTIVE, then inserts |
| All-or-nothing submission | One transaction | Submitted students must equal the roster exactly |
| Reason and audit on every change | `ck_attendance_change_complete`, append-only trigger | Audit row written in the same transaction as the change |
| No silent history changes | Records cannot be deleted; foreign keys block removing registrations | Registration services never write to `attendance_records` |
| Valid semester, assignment, dates | Foreign keys, checks | Session date must be in the semester and not in the future |

### Roster on a class date

```text
SELECT r.id, r.student_id
FROM   course_registrations r
WHERE  r.offering_id = $1
  AND  r.status IN ('ACTIVE','WITHDRAWN')
  AND  r.effective_from <= $2
  AND  (r.effective_to IS NULL OR r.effective_to > $2);
```

The dates decide, not the current status, so a student who withdrew on 10 October is still on the
roster for 5 October.

### Counting

Only SUBMITTED sessions count. A = records whose policy treatment is ATTENDED. T = ATTENDED +
NOT_ATTENDED. The threshold test is the integer comparison `100*A < P*T`, never a rounded
percentage. Displayed percentages are cut, not rounded, to two decimals, so 74.996% never appears
as 75%.

Counts come from saved records, not from registration dates. A backdated registration therefore
adds no absences: the student shows as "not recorded" for earlier submitted sessions until someone
adds a record explicitly, with a reason. A backdated withdrawal leaves existing records as they are.

### Lock order

Always the same, to avoid deadlocks: offerings (ascending id), students (ascending id), session,
records. Registration changes lock the offering `FOR UPDATE`. Attendance submission locks it
`FOR SHARE`, so the roster cannot change midway, then the session `FOR UPDATE`. The second of two
faculty submitting together finds the session SUBMITTED and gets a 409. Timetable changes take one
advisory lock per semester while conflicts are checked.

## 5. Seeded reference data

Created by migration in every environment: one institute, the four roles, permissions and role
grants, the seven course categories, four class types and the default policy (75% required, 80%
warning; PRESENT and ON_DUTY attended, ABSENT not attended, EXCUSED excluded). The first admin
is created by `npm run create-admin`, not by a migration. Demo data comes only from `npm run seed`.
