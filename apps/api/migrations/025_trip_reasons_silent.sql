-- Trip exceptions, second pass (ADR 0015, answers in ADR 0017): a cancel reason parents may see,
-- the office ending a running trip, and an alert when a crew phone stops sending.

-- Picked from a fixed list, so it is safe to show parents; the free-text reason stays with the school.
ALTER TABLE trips ADD COLUMN cancel_reason_code text
  CHECK (cancel_reason_code IN ('weather', 'breakdown', 'school_closed', 'other')),
  ADD CONSTRAINT trips_cancel_code_check CHECK (cancel_reason_code IS NULL OR status = 'cancelled');

-- A running trip ended by the office (for example the crew phone died). It completes with the
-- fixes already committed as its final sequence, so trips_check1 and the capture session check hold.
ALTER TABLE trips
  ADD COLUMN ended_by text,
  ADD COLUMN end_reason text CHECK (char_length(end_reason) BETWEEN 1 AND 200),
  ADD CONSTRAINT trips_office_end_check CHECK ((ended_by IS NULL) = (end_reason IS NULL) AND (ended_by IS NULL OR status = 'completed'));

-- Set when a phone trip with no tracker has had no fix for a while; cleared by the next recently
-- captured fix. Each loss alerts at most once, and a trip at most once per 20 minutes.
-- last_fix_at: when the server last received a fix, written under the trip row lock so the silent
-- check (an UPDATE that Postgres rechecks after waiting on that lock) never misses one.
ALTER TABLE trips ADD COLUMN signal_lost_at timestamptz, ADD COLUMN last_fix_at timestamptz;
UPDATE trips t SET last_fix_at = (SELECT max(f.received_at) FROM location_fixes f WHERE f.school_id = t.school_id AND f.trip_id = t.id)
  WHERE t.status = 'active';

ALTER TABLE notification_outbox DROP CONSTRAINT notification_outbox_kind_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_kind_check
  CHECK (kind IN ('trip_started', 'trip_ended', 'bus_near', 'student_boarded', 'student_dropped',
    'trip_cancelled', 'trip_delayed', 'trip_changed', 'trip_signal_lost'));

ALTER TABLE trip_exception_events DROP CONSTRAINT trip_exception_events_kind_check;
ALTER TABLE trip_exception_events ADD CONSTRAINT trip_exception_events_kind_check
  CHECK (kind IN ('cancelled', 'delayed', 'reassigned', 'ended'));
