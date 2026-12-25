-- Up Migration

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
