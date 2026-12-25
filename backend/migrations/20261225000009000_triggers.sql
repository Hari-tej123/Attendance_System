-- Up Migration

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
