-- Panic response (ADR 0011). A live panic press opens an incident for the school's dispatchers, or
-- joins the vehicle's open one if it was pressed again within 10 minutes, so a stuck or repeatedly
-- pressed button is one incident, not a flood. The presses themselves stay in device_events as
-- evidence. Parents are never alerted from here (ADR 0011, point 1).
CREATE TABLE panic_incidents (
  school_id text NOT NULL,
  id uuid NOT NULL,
  vehicle_id text NOT NULL,
  device_id text NOT NULL,
  -- The trip running on this vehicle when the incident opened, if any.
  trip_id uuid,
  opened_at timestamptz NOT NULL DEFAULT now(),
  last_press_at timestamptz NOT NULL DEFAULT now(),
  presses integer NOT NULL DEFAULT 1 CHECK (presses >= 1),
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  acknowledged_at timestamptz,
  acknowledged_by text,
  resolved_at timestamptz,
  resolved_by text,
  resolution text CHECK (resolution IN ('genuine', 'accidental', 'test')),
  note text CHECK (char_length(note) <= 500),
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (device_id, school_id, vehicle_id) REFERENCES tracking_devices(id, school_id, vehicle_id),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips(school_id, id),
  CHECK ((acknowledged_at IS NULL) = (acknowledged_by IS NULL)),
  CHECK ((resolved_at IS NULL) = (resolved_by IS NULL) AND (resolved_at IS NULL) = (resolution IS NULL)),
  -- Resolving acknowledges: no incident is closed without someone having seen it.
  CHECK (resolved_at IS NULL OR acknowledged_at IS NOT NULL)
);
CREATE INDEX panic_incidents_open ON panic_incidents (school_id, vehicle_id, last_press_at DESC) WHERE resolved_at IS NULL;
CREATE INDEX panic_incidents_recent ON panic_incidents (school_id, opened_at DESC);

-- Incidents are a record of what happened and who responded: a resolved incident is never
-- rewritten, and an acknowledgement keeps its first person and time. No role may delete one.
CREATE FUNCTION panic_incidents_keep_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'panic incidents are kept'; END IF;
  IF OLD.resolved_at IS NOT NULL THEN RAISE EXCEPTION 'a resolved panic incident is not changed'; END IF;
  IF OLD.acknowledged_at IS NOT NULL AND (NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at
      OR NEW.acknowledged_by IS DISTINCT FROM OLD.acknowledged_by) THEN
    RAISE EXCEPTION 'an acknowledgement is not changed';
  END IF;
  IF NEW.opened_at IS DISTINCT FROM OLD.opened_at OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
      OR NEW.device_id IS DISTINCT FROM OLD.device_id OR NEW.trip_id IS DISTINCT FROM OLD.trip_id THEN
    RAISE EXCEPTION 'where and when a panic incident opened is not changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER panic_incidents_keep_record BEFORE UPDATE OR DELETE ON panic_incidents
  FOR EACH ROW EXECUTE FUNCTION panic_incidents_keep_record();
