-- Up Migration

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
