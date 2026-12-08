-- Bus-near alerts and live stop ETAs (ADR 0010).
ALTER TABLE notification_outbox DROP CONSTRAINT notification_outbox_kind_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_kind_check
  CHECK (kind IN ('trip_started', 'trip_ended', 'bus_near'));

-- Evaluator state per active routed trip: capped progress along the route and the latest stop
-- ETAs, which the guardian snapshot reads. Written only by the background evaluator.
CREATE TABLE trip_progress (
  school_id text NOT NULL,
  trip_id uuid NOT NULL,
  along_m double precision,
  evaluated_at timestamptz NOT NULL,
  -- { stopId: { etaSeconds, distanceM, basis } } for stops not yet reached.
  etas jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (school_id, trip_id),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips (school_id, id)
);
-- Newest sample time seen, so an unchanged trip is skipped instead of re-evaluated every tick.
ALTER TABLE trip_progress ADD COLUMN last_sample_ms bigint;
