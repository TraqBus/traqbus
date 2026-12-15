-- Per-bus compliance profile (#99) and the monthly state report (#128).
-- Keep changes so a later setting cannot rewrite the threshold in a closed month's report.
CREATE TABLE school_speed_limits (
  school_id text NOT NULL REFERENCES schools(id),
  revision bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  speed_limit_kmh integer NOT NULL CHECK (speed_limit_kmh BETWEEN 1 AND 200)
);
CREATE INDEX school_speed_limits_latest ON school_speed_limits (school_id, recorded_at DESC, revision DESC);

-- Recover existing trip windows only when the recorded transition times are known.
ALTER TABLE trips ADD COLUMN ended_at timestamptz;
UPDATE trips t SET started_at = coalesce(t.started_at, bounds.started_at), ended_at = bounds.ended_at
FROM (
  SELECT school_id, trip_id, min(created_at) FILTER (WHERE kind = 'trip_started') AS started_at,
    min(created_at) FILTER (WHERE kind = 'trip_ended') AS ended_at
  FROM notification_outbox WHERE kind IN ('trip_started', 'trip_ended') GROUP BY school_id, trip_id
) bounds WHERE t.status = 'completed' AND t.school_id = bounds.school_id AND t.id = bounds.trip_id;

CREATE VIEW report_trip_windows AS
SELECT school_id, id AS trip_id, vehicle_id, location_source, started_at, ended_at FROM trips
WHERE started_at IS NOT NULL AND vehicle_id IS NOT NULL
  AND (status = 'active' OR (status = 'completed' AND ended_at IS NOT NULL));

-- Each save adds a revision; nothing is edited in place, so an earlier month's report is
-- reproducible and a change of document is visible later. The latest revision is the profile.
-- documents: [{ kind, number, issueDate, expiryDate }], validated by the API (compliance/profiles.ts).
-- driver, attendant: { name, licenceNumber, licenceExpiry, policeVerificationDate, medicalDate } or null.
CREATE TABLE vehicle_compliance_versions (
  school_id text NOT NULL,
  vehicle_id text NOT NULL,
  revision bigint GENERATED ALWAYS AS IDENTITY,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  recorded_by text NOT NULL,
  recorded_role text GENERATED ALWAYS AS ('dispatcher'::text) STORED,
  documents jsonb NOT NULL CHECK (jsonb_typeof(documents) = 'array'),
  driver jsonb CHECK (jsonb_typeof(driver) = 'object'),
  attendant jsonb CHECK (jsonb_typeof(attendant) = 'object'),
  PRIMARY KEY (school_id, vehicle_id, revision),
  FOREIGN KEY (school_id, vehicle_id) REFERENCES vehicles(school_id, id),
  FOREIGN KEY (school_id, recorded_by, recorded_role) REFERENCES school_members(school_id, user_id, role)
);

CREATE FUNCTION vehicle_compliance_keep_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'compliance revisions are kept; save a new revision instead';
END $$;
CREATE TRIGGER vehicle_compliance_keep_record BEFORE UPDATE OR DELETE ON vehicle_compliance_versions
  FOR EACH ROW EXECUTE FUNCTION vehicle_compliance_keep_record();
