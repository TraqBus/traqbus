-- Removing access from the school office app (ADR 0003: revocations are audited). Who removed the
-- membership and why. Rows revoked before this migration (by an operator with the runbook) have
-- revoked_at and no revoked_by; the checks are NOT VALID so those rows stay as they are, and every
-- insert or update from now on must name who removed the person and why.
-- A restored member (re-invited) keeps the last removal's revoked_by and reason until removed again.
ALTER TABLE school_members ADD COLUMN revoked_by text CHECK (char_length(revoked_by) BETWEEN 1 AND 200);
ALTER TABLE school_members ADD COLUMN revoke_reason text CHECK (char_length(revoke_reason) BETWEEN 1 AND 200);
ALTER TABLE school_members ADD CONSTRAINT school_members_revoked_by_set
  CHECK (revoked_at IS NULL OR revoked_by IS NOT NULL) NOT VALID;
ALTER TABLE school_members ADD CONSTRAINT school_members_revoke_reason_set
  CHECK ((revoked_by IS NULL) = (revoke_reason IS NULL)) NOT VALID;
-- Undo within a day (members.ts restore): who restored a membership the office removed, and when.
ALTER TABLE school_members ADD COLUMN restored_at timestamptz;
ALTER TABLE school_members ADD COLUMN restored_by text CHECK (char_length(restored_by) BETWEEN 1 AND 200);
ALTER TABLE school_members ADD CONSTRAINT school_members_restored_set CHECK ((restored_at IS NULL) = (restored_by IS NULL));

-- The full history of removals and undos (ADR 0003: revocations are audited). One row per change,
-- written in the same transaction; school_members only holds the current state. Append-only.
CREATE TABLE member_access_events (
  id bigserial PRIMARY KEY,
  school_id text NOT NULL,
  user_id text NOT NULL,
  role text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('remove', 'restore')),
  actor text NOT NULL CHECK (char_length(actor) BETWEEN 1 AND 200),
  reason text CHECK (char_length(reason) BETWEEN 1 AND 200),
  at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'remove') = (reason IS NOT NULL)),
  FOREIGN KEY (school_id, user_id, role) REFERENCES school_members (school_id, user_id, role)
);
CREATE INDEX member_access_events_member ON member_access_events (school_id, user_id, role, at);
CREATE FUNCTION member_access_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'member access events are append-only';
END $$;
CREATE TRIGGER member_access_events_append_only BEFORE UPDATE OR DELETE ON member_access_events
  FOR EACH ROW EXECUTE FUNCTION member_access_events_append_only();
CREATE TRIGGER member_access_events_no_truncate BEFORE TRUNCATE ON member_access_events
  FOR EACH STATEMENT EXECUTE FUNCTION member_access_events_append_only();
