CREATE TABLE schools (
  id text PRIMARY KEY
);

CREATE TABLE students (
  school_id text NOT NULL REFERENCES schools(id),
  id text NOT NULL,
  roster_number text NOT NULL,
  PRIMARY KEY (school_id, id),
  UNIQUE (school_id, roster_number)
);

CREATE TABLE school_members (
  school_id text NOT NULL REFERENCES schools(id),
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('dispatcher', 'crew', 'guardian')),
  revoked_at timestamptz,
  PRIMARY KEY (school_id, user_id, role)
);

CREATE TABLE guardian_links (
  school_id text NOT NULL,
  student_id text NOT NULL,
  guardian_id text NOT NULL,
  guardian_role text GENERATED ALWAYS AS ('guardian'::text) STORED,
  PRIMARY KEY (school_id, student_id, guardian_id),
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id),
  FOREIGN KEY (school_id, guardian_id, guardian_role)
    REFERENCES school_members(school_id, user_id, role)
);

CREATE TABLE trips (
  school_id text NOT NULL REFERENCES schools(id),
  id uuid NOT NULL,
  service_date date NOT NULL,
  crew_id text NOT NULL,
  crew_role text GENERATED ALWAYS AS ('crew'::text) STORED,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'active', 'completed')),
  capture_session uuid,
  final_sequence bigint CHECK (final_sequence BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (school_id, crew_id, crew_role) REFERENCES school_members(school_id, user_id, role),
  CHECK ((status = 'scheduled') = (capture_session IS NULL)),
  CHECK ((status = 'completed') = (final_sequence IS NOT NULL))
);

CREATE TABLE trip_students (
  school_id text NOT NULL,
  trip_id uuid NOT NULL,
  student_id text NOT NULL,
  PRIMARY KEY (school_id, trip_id, student_id),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips(school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id)
);

CREATE TABLE location_fixes (
  school_id text NOT NULL,
  trip_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence BETWEEN 1 AND 9007199254740991),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  captured_at bigint NOT NULL CHECK (captured_at BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (school_id, trip_id, sequence),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips(school_id, id)
);
