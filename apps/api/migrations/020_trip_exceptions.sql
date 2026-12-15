-- Trip exceptions (#67, #120, ADR 0015): a dispatcher cancels a scheduled trip, the dispatcher or
-- the trip's crew reports a delay, a dispatcher swaps the bus or crew on a scheduled trip. Guardians
-- are told through the outbox, and every exception leaves an audit row.

-- Cancelled: only from scheduled, so a cancelled trip never had a capture session or fixes.
ALTER TABLE trips DROP CONSTRAINT trips_status_check;
ALTER TABLE trips ADD CONSTRAINT trips_status_check
  CHECK (status IN ('scheduled', 'active', 'completed', 'cancelled'));
ALTER TABLE trips DROP CONSTRAINT trips_check;
ALTER TABLE trips ADD CONSTRAINT trips_capture_session_check
  CHECK ((status IN ('scheduled', 'cancelled')) = (capture_session IS NULL));
-- trips_check1 (completed exactly when final_sequence is set) still holds as written.

ALTER TABLE trips
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by text,
  ADD COLUMN cancel_reason text CHECK (char_length(cancel_reason) BETWEEN 1 AND 200),
  ADD CONSTRAINT trips_cancelled_check CHECK (
    (status = 'cancelled') = (cancelled_at IS NOT NULL)
    AND (cancelled_at IS NULL) = (cancelled_by IS NULL)
    AND (cancelled_at IS NULL) = (cancel_reason IS NULL));

-- Delay is advisory: the trip runs as planned, guardians are told it is running late.
-- The latest report replaces the previous one.
ALTER TABLE trips
  ADD COLUMN delay_minutes integer CHECK (delay_minutes BETWEEN 5 AND 120),
  ADD COLUMN delay_note text CHECK (char_length(delay_note) BETWEEN 1 AND 140),
  ADD COLUMN delay_reported_at timestamptz,
  ADD COLUMN delay_reported_by text,
  ADD CONSTRAINT trips_delay_check CHECK (
    (delay_minutes IS NULL) = (delay_reported_at IS NULL)
    AND (delay_minutes IS NULL) = (delay_reported_by IS NULL)
    AND (delay_minutes IS NOT NULL OR delay_note IS NULL));

-- New push kinds. not_before holds a delay push back so a trip sends at most one delay push per
-- 10 minutes; a newer report rewrites the held row instead of adding another.
ALTER TABLE notification_outbox DROP CONSTRAINT notification_outbox_kind_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_kind_check
  CHECK (kind IN ('trip_started', 'trip_ended', 'bus_near', 'student_boarded', 'student_dropped',
    'trip_cancelled', 'trip_delayed', 'trip_changed'));
ALTER TABLE notification_outbox ADD COLUMN not_before timestamptz;
CREATE INDEX notification_outbox_trip_kind ON notification_outbox (school_id, trip_id, kind, id DESC);

-- Who did what to a trip, when, and what it was before and after. Append-only: the runtime role
-- may insert and read, and a trigger refuses updates and deletes from any role.
CREATE TABLE trip_exception_events (
  id bigserial PRIMARY KEY,
  school_id text NOT NULL,
  trip_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('cancelled', 'delayed', 'reassigned')),
  actor_id text NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('dispatcher', 'crew')),
  at timestamptz NOT NULL DEFAULT now(),
  before jsonb NOT NULL,
  after jsonb NOT NULL,
  FOREIGN KEY (school_id, trip_id) REFERENCES trips (school_id, id),
  FOREIGN KEY (school_id, actor_id, actor_role) REFERENCES school_members (school_id, user_id, role)
);
CREATE INDEX trip_exception_events_trip ON trip_exception_events (school_id, trip_id, id);

CREATE FUNCTION trip_exception_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'trip exception events are append-only';
END $$;
CREATE TRIGGER trip_exception_events_append_only BEFORE UPDATE OR DELETE ON trip_exception_events
  FOR EACH ROW EXECUTE FUNCTION trip_exception_events_append_only();
CREATE TRIGGER trip_exception_events_no_truncate BEFORE TRUNCATE ON trip_exception_events
  FOR EACH STATEMENT EXECUTE FUNCTION trip_exception_events_append_only();
