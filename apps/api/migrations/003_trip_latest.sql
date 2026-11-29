-- Latest-location read model: one row per trip, updated only when a newer fix
-- commits. Guardian reads and future live fan-out read this instead of scanning
-- the append-heavy location_fixes on every poll (#12). received_at is carried
-- from the fix so freshness stays a server-time signal.
CREATE TABLE trip_latest (
  school_id text NOT NULL,
  trip_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence BETWEEN 1 AND 9007199254740991),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  captured_at bigint NOT NULL CHECK (captured_at BETWEEN 0 AND 9007199254740991),
  received_at timestamptz NOT NULL,
  PRIMARY KEY (school_id, trip_id),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips(school_id, id)
);
