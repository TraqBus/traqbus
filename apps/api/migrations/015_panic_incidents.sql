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
  -- Where it opened (kept), and the latest position from later presses.
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  last_latitude double precision CHECK (last_latitude IS NULL OR last_latitude BETWEEN -90 AND 90),
  last_longitude double precision CHECK (last_longitude IS NULL OR last_longitude BETWEEN -180 AND 180),
  acknowledged_at timestamptz,
  acknowledged_by text,
  acknowledged_role text GENERATED ALWAYS AS (CASE WHEN acknowledged_by IS NULL THEN NULL ELSE 'dispatcher' END) STORED,
  resolved_at timestamptz,
  resolved_by text,
  resolved_role text GENERATED ALWAYS AS (CASE WHEN resolved_by IS NULL THEN NULL ELSE 'dispatcher' END) STORED,
  resolution text CHECK (resolution IN ('genuine', 'accidental', 'test')),
  note text CHECK (char_length(note) <= 500),
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (device_id, school_id, vehicle_id) REFERENCES tracking_devices(id, school_id, vehicle_id),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips(school_id, id),
  -- Only a dispatcher of this school acknowledges or resolves.
  FOREIGN KEY (school_id, acknowledged_by, acknowledged_role) REFERENCES school_members(school_id, user_id, role),
  FOREIGN KEY (school_id, resolved_by, resolved_role) REFERENCES school_members(school_id, user_id, role),
  CHECK ((acknowledged_at IS NULL) = (acknowledged_by IS NULL)),
  CHECK ((resolved_at IS NULL) = (resolved_by IS NULL) AND (resolved_at IS NULL) = (resolution IS NULL)),
  -- Resolving acknowledges: no incident is closed without someone having seen it.
  CHECK (resolved_at IS NULL OR acknowledged_at IS NOT NULL)
);
CREATE INDEX panic_incidents_open ON panic_incidents (school_id, vehicle_id, last_press_at DESC) WHERE resolved_at IS NULL;
CREATE INDEX panic_incidents_recent ON panic_incidents (school_id, opened_at DESC);
-- The trip on a bus when a panic opens (ingest.ts).
CREATE INDEX trips_active_vehicle ON trips (school_id, vehicle_id) WHERE status = 'active';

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
      OR NEW.device_id IS DISTINCT FROM OLD.device_id OR NEW.trip_id IS DISTINCT FROM OLD.trip_id
      OR NEW.latitude IS DISTINCT FROM OLD.latitude OR NEW.longitude IS DISTINCT FROM OLD.longitude THEN
    RAISE EXCEPTION 'where and when a panic incident opened is not changed';
  END IF;
  -- Times are the database's, never the caller's: nothing can be backdated.
  IF OLD.acknowledged_at IS NULL AND NEW.acknowledged_at IS NOT NULL THEN NEW.acknowledged_at := now(); END IF;
  IF NEW.resolved_at IS NOT NULL THEN NEW.resolved_at := now(); END IF;
  IF NEW.last_press_at IS DISTINCT FROM OLD.last_press_at THEN NEW.last_press_at := now(); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER panic_incidents_keep_record BEFORE UPDATE OR DELETE ON panic_incidents
  FOR EACH ROW EXECUTE FUNCTION panic_incidents_keep_record();
