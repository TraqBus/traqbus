-- School operations (ADR 0018): school profile, staff and bus records, stop times, files,
-- messages to parents, complaints, crew check-in, bus issues, crew SOS and trip alerts.

ALTER TABLE schools
  ADD COLUMN name text CHECK (char_length(name) BETWEEN 1 AND 120),
  ADD COLUMN address text CHECK (char_length(address) BETWEEN 1 AND 300),
  ADD COLUMN phone text CHECK (phone ~ '^\+?[0-9]{3,15}$'),
  ADD COLUMN emergency_phone text CHECK (emergency_phone ~ '^\+?[0-9]{3,15}$'),
  ADD COLUMN session_name text CHECK (char_length(session_name) BETWEEN 1 AND 40),
  ADD COLUMN session_start date,
  ADD COLUMN session_end date,
  ADD CONSTRAINT schools_session_check CHECK (session_end IS NULL OR session_start IS NULL OR session_end > session_start);

-- The bus's usual route. A trip still names its own bus and route; this only fills the form.
ALTER TABLE vehicles
  ADD COLUMN capacity integer CHECK (capacity BETWEEN 1 AND 100),
  ADD COLUMN active boolean NOT NULL DEFAULT true,
  ADD COLUMN route_id text,
  ADD FOREIGN KEY (school_id, route_id) REFERENCES routes (school_id, id) ON DELETE SET NULL (route_id);

ALTER TABLE route_stops ADD COLUMN planned_time time
  CHECK (planned_time IS NULL OR date_trunc('minute', planned_time) = planned_time);

-- Drivers and conductors as people, whether or not they have a Traqbus sign-in (user_id).
CREATE TABLE staff (
  school_id text NOT NULL REFERENCES schools (id),
  id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('driver', 'conductor')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  phone text CHECK (phone ~ '^\+91[6-9][0-9]{9}$'),
  emergency_name text CHECK (char_length(emergency_name) BETWEEN 1 AND 80),
  emergency_phone text CHECK (emergency_phone ~ '^\+91[6-9][0-9]{9}$'),
  vehicle_id text,
  user_id text,
  crew_role text GENERATED ALWAYS AS (CASE WHEN user_id IS NULL THEN NULL ELSE 'crew' END) STORED,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, id),
  UNIQUE (school_id, user_id),
  FOREIGN KEY (school_id, vehicle_id) REFERENCES vehicles (school_id, id),
  FOREIGN KEY (school_id, user_id, crew_role) REFERENCES school_members (school_id, user_id, role)
);

-- A crew member says they are on duty today. Once a day.
CREATE TABLE crew_checkins (
  school_id text NOT NULL,
  user_id text NOT NULL,
  crew_role text GENERATED ALWAYS AS ('crew'::text) STORED,
  service_date date NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, service_date, user_id),
  FOREIGN KEY (school_id, user_id, crew_role) REFERENCES school_members (school_id, user_id, role)
);

CREATE TABLE vehicle_issues (
  school_id text NOT NULL,
  id uuid NOT NULL,
  trip_id uuid NOT NULL,
  vehicle_id text,
  reported_by text NOT NULL,
  category text NOT NULL CHECK (category IN ('breakdown', 'tyre', 'brakes', 'accident', 'other')),
  note text CHECK (char_length(note) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by text,
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips (school_id, id),
  CHECK ((resolved_at IS NULL) = (resolved_by IS NULL))
);
CREATE INDEX vehicle_issues_recent ON vehicle_issues (school_id, created_at DESC);

CREATE TABLE complaints (
  school_id text NOT NULL,
  id uuid NOT NULL,
  guardian_id text NOT NULL,
  guardian_role text GENERATED ALWAYS AS ('guardian'::text) STORED,
  student_id text,
  category text NOT NULL CHECK (category IN ('late', 'driving', 'behaviour', 'bus', 'app', 'other')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  response text CHECK (char_length(response) BETWEEN 1 AND 1000),
  responded_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  first_response_at timestamptz,
  resolved_at timestamptz,
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (school_id, guardian_id, guardian_role) REFERENCES school_members (school_id, user_id, role),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL))
);
CREATE INDEX complaints_recent ON complaints (school_id, created_at DESC);
CREATE INDEX complaints_guardian ON complaints (school_id, guardian_id, created_at DESC);

-- Messages from the school. Who gets one is fixed when it is sent, so the office sees a true
-- count and a later route change does not move an old message to other parents.
CREATE TABLE announcements (
  school_id text NOT NULL REFERENCES schools (id),
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('general', 'emergency', 'route_change')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  target text NOT NULL CHECK (target IN ('all', 'route', 'vehicle', 'student')),
  target_id text,
  target_label text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, id),
  CHECK ((target = 'all') = (target_id IS NULL))
);
CREATE TABLE announcement_recipients (
  school_id text NOT NULL,
  announcement_id uuid NOT NULL,
  guardian_id text NOT NULL,
  PRIMARY KEY (school_id, announcement_id, guardian_id),
  FOREIGN KEY (school_id, announcement_id) REFERENCES announcements (school_id, id)
);
CREATE INDEX announcement_recipients_guardian ON announcement_recipients (school_id, guardian_id);
CREATE INDEX announcements_recent ON announcements (school_id, created_at DESC);

-- Small scans and photos: bus and staff papers (office), a photo on a complaint or an issue.
-- shortcut: kept in Postgres, 2 MB each; move to object storage when a school nears 1 GB.
CREATE TABLE files (
  school_id text NOT NULL REFERENCES schools (id),
  id uuid NOT NULL,
  owner_kind text NOT NULL CHECK (owner_kind IN ('vehicle', 'staff', 'complaint', 'issue')),
  owner_id text NOT NULL,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  content_type text NOT NULL CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 2097152),
  uploaded_by text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, id)
);
CREATE INDEX files_owner ON files (school_id, owner_kind, owner_id);

-- Off route, a long stop, or over the speed limit, seen by the evaluator. One open row per kind.
CREATE TABLE trip_alerts (
  id bigserial PRIMARY KEY,
  school_id text NOT NULL,
  trip_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('off_route', 'long_stop', 'overspeed')),
  value integer NOT NULL, -- metres off the route, minutes stopped, or km/h: the worst seen
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  FOREIGN KEY (school_id, trip_id) REFERENCES trips (school_id, id)
);
CREATE UNIQUE INDEX trip_alerts_open ON trip_alerts (school_id, trip_id, kind) WHERE closed_at IS NULL;
CREATE INDEX trip_alerts_recent ON trip_alerts (school_id, opened_at DESC);
-- Set once the bus has been on its route, so the drive from the depot is not "off route".
ALTER TABLE trip_progress ADD COLUMN joined_route boolean NOT NULL DEFAULT false;

-- SOS from the crew app: no tracker, and perhaps no bus on the trip, but always a trip.
ALTER TABLE panic_incidents ALTER COLUMN device_id DROP NOT NULL, ALTER COLUMN vehicle_id DROP NOT NULL,
  ADD CONSTRAINT panic_incidents_source_check CHECK (device_id IS NOT NULL OR trip_id IS NOT NULL),
  ADD CONSTRAINT panic_incidents_device_bus_check CHECK (device_id IS NULL OR vehicle_id IS NOT NULL);

ALTER TABLE notification_outbox DROP CONSTRAINT notification_outbox_kind_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_kind_check
  CHECK (kind IN ('trip_started', 'trip_ended', 'bus_near', 'student_boarded', 'student_dropped', 'student_absent',
    'trip_cancelled', 'trip_delayed', 'trip_changed', 'trip_signal_lost', 'announcement', 'complaint_update'));
