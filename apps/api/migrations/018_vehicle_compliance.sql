-- Per-bus compliance profile (#99) and the monthly state report (#128).
-- The speed a school counts as over-speed in its report. 40 km/h is the CBSE school-bus limit.
ALTER TABLE schools ADD COLUMN speed_limit_kmh integer NOT NULL DEFAULT 40
  CHECK (speed_limit_kmh BETWEEN 1 AND 200);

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
