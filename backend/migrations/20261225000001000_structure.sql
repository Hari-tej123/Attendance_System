-- Up Migration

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
