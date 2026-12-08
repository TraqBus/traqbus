-- Hardware location ingestion (AIS-140 VLTDs, existing GPS vendor feeds).
-- Device positions live apart from phone fixes so compliance-device data is never
-- silently mixed with, or replaced by, phone GPS. A trip declares its location source.

CREATE TABLE vehicles (
  school_id text NOT NULL REFERENCES schools(id),
  id text NOT NULL,
  registration text NOT NULL,
  PRIMARY KEY (school_id, id),
  UNIQUE (school_id, registration)
);

-- Device ids (e.g. IMEI) are globally unique so the ingest route can resolve the school
-- from the device alone. Only a SHA-256 of the device secret is stored.
CREATE TABLE tracking_devices (
  id text PRIMARY KEY,
  school_id text NOT NULL,
  vehicle_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('ais140', 'vendor_feed', 'other')),
  secret_sha256 text NOT NULL CHECK (secret_sha256 ~ '^[0-9a-f]{64}$'),
  revoked_at timestamptz,
  FOREIGN KEY (school_id, vehicle_id) REFERENCES vehicles(school_id, id),
  UNIQUE (id, school_id, vehicle_id)
);

CREATE TABLE vehicle_positions (
  device_id text NOT NULL,
  school_id text NOT NULL,
  vehicle_id text NOT NULL,
  captured_at bigint NOT NULL CHECK (captured_at BETWEEN 0 AND 9007199254740991),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  received_at timestamptz NOT NULL DEFAULT now(),
  -- Idempotent retries: a device resending the same reading is a no-op.
  -- A second, different reading in the same millisecond is also dropped (documented).
  PRIMARY KEY (device_id, captured_at),
  -- A position can only ever belong to its own device's school and vehicle.
  FOREIGN KEY (device_id, school_id, vehicle_id) REFERENCES tracking_devices(id, school_id, vehicle_id)
);
CREATE INDEX vehicle_positions_latest ON vehicle_positions (school_id, vehicle_id, captured_at DESC);

ALTER TABLE trips
  ADD COLUMN location_source text NOT NULL DEFAULT 'phone' CHECK (location_source IN ('phone', 'device')),
  ADD COLUMN vehicle_id text,
  ADD CONSTRAINT trips_vehicle_fk FOREIGN KEY (school_id, vehicle_id) REFERENCES vehicles(school_id, id),
  ADD CONSTRAINT trips_device_needs_vehicle CHECK (location_source = 'phone' OR vehicle_id IS NOT NULL);
