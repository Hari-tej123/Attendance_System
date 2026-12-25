-- Up Migration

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
