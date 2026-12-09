-- Device telemetry beyond position (#153, groundwork for #97 panic, #98 health, #106 speed).
-- Nothing here is vendor specific: adapters (AIS-140 gateway, vendor feeds) write the same rows.

-- Speed and whether the reading was live or replayed from the unit's buffer. NULL when the
-- source does not report it (phone-style HTTPS ingest, older rows).
ALTER TABLE vehicle_positions
  ADD COLUMN speed_kmh real CHECK (speed_kmh IS NULL OR speed_kmh BETWEEN 0 AND 400),
  ADD COLUMN live boolean;

-- When the unit was last heard from on any packet (position, health, login), so a silent
-- tracker is visible even while it has no GPS fix. Updated at most every 30 s per device.
ALTER TABLE tracking_devices ADD COLUMN last_seen_at timestamptz;

-- Panic and health packets. Health field layouts differ by vendor and are unverified, so the
-- raw fields are kept as sent; interpretation lives in the vendor profile, not the schema.
CREATE TABLE device_events (
  id bigserial PRIMARY KEY,
  device_id text NOT NULL,
  school_id text NOT NULL,
  vehicle_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('emergency', 'health')),
  captured_at bigint CHECK (captured_at IS NULL OR captured_at BETWEEN 0 AND 9007199254740991),
  live boolean NOT NULL,
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  fields text[] NOT NULL CHECK (cardinality(fields) <= 64),
  received_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (device_id, school_id, vehicle_id) REFERENCES tracking_devices(id, school_id, vehicle_id)
);
CREATE INDEX device_events_recent ON device_events (school_id, vehicle_id, received_at DESC);
-- A buffered emergency replayed after reconnect is the same event, not a new one.
CREATE UNIQUE INDEX device_events_emergency_once ON device_events (device_id, captured_at) WHERE kind = 'emergency';
-- The 30-day health purge scans only health rows.
CREATE INDEX device_events_health_age ON device_events (received_at) WHERE kind = 'health';
-- Emergencies are incident evidence: no role, including the runtime's health purge, may delete one.
CREATE FUNCTION device_events_keep_emergencies() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.kind = 'emergency' THEN RAISE EXCEPTION 'emergency events are kept'; END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER device_events_keep_emergencies BEFORE DELETE ON device_events
  FOR EACH ROW EXECUTE FUNCTION device_events_keep_emergencies();

-- Raw packets, recorded only while capture is switched on (GATEWAY_CAPTURE_UNTIL), so a new
-- vendor's real packet layout can be read before writing its profile. Includes packets from
-- unknown units and packets that failed to parse. Kept 7 days.
CREATE TABLE gateway_captures (
  id bigserial PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now(),
  remote text NOT NULL,
  imei text,
  packet text NOT NULL CHECK (length(packet) <= 2048),
  outcome text NOT NULL
);
CREATE INDEX gateway_captures_time ON gateway_captures (received_at);
