-- Boarding and drop-off (#115, ADR 0012). The crew marks each student on a trip; guardians are
-- told when their child boards or gets off. Append-only: a correction is a new event ('cleared'
-- undoes the last mark), so the record of who marked what and when is never rewritten.
CREATE TABLE attendance_events (
  id bigserial PRIMARY KEY,
  school_id text NOT NULL,
  trip_id uuid NOT NULL,
  student_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('boarded', 'dropped', 'absent', 'cleared')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'qr')),
  -- When the crew tapped (device clock, ms). Offline marks arrive later; received_at says when.
  recorded_at bigint NOT NULL CHECK (recorded_at BETWEEN 0 AND 9007199254740991),
  received_at timestamptz NOT NULL DEFAULT now(),
  recorded_by text NOT NULL,
  -- The client's id for this tap, so an offline retry is stored once.
  client_event_id uuid NOT NULL,
  UNIQUE (school_id, client_event_id),
  FOREIGN KEY (school_id, trip_id, student_id) REFERENCES trip_students(school_id, trip_id, student_id)
);
CREATE INDEX attendance_latest ON attendance_events (school_id, trip_id, student_id, recorded_at DESC, id DESC);

ALTER TABLE notification_outbox DROP CONSTRAINT notification_outbox_kind_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_kind_check
  CHECK (kind IN ('trip_started', 'trip_ended', 'bus_near', 'student_boarded', 'student_dropped'));
