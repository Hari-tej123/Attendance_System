-- Up Migration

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
