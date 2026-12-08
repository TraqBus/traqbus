-- Routes, ordered stops and student stop assignments (ADR 0010). A trip may follow a route.
CREATE TABLE routes (
  school_id text NOT NULL REFERENCES schools (id),
  id text NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  PRIMARY KEY (school_id, id)
);

CREATE TABLE route_stops (
  school_id text NOT NULL,
  route_id text NOT NULL,
  id text NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  PRIMARY KEY (school_id, route_id, id),
  -- Deferrable so a reorder can swap positions inside one transaction.
  UNIQUE (school_id, route_id, position) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (school_id, route_id) REFERENCES routes (school_id, id) ON DELETE CASCADE
);

-- One stop per student per route (a student may ride a morning and an evening route).
CREATE TABLE student_stops (
  school_id text NOT NULL,
  route_id text NOT NULL,
  student_id text NOT NULL,
  stop_id text NOT NULL,
  PRIMARY KEY (school_id, route_id, student_id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  -- No cascade: removing a stop (or its route) while students are assigned is refused, and
  -- the API reports which students to move first, instead of silently unassigning them.
  FOREIGN KEY (school_id, route_id, stop_id) REFERENCES route_stops (school_id, route_id, id)
);
CREATE INDEX student_stops_by_stop ON student_stops (school_id, route_id, stop_id);

ALTER TABLE trips ADD COLUMN route_id text;
-- No cascade: a route used by any trip cannot be deleted (API answers 409).
ALTER TABLE trips ADD FOREIGN KEY (school_id, route_id) REFERENCES routes (school_id, id);
CREATE INDEX trips_by_route ON trips (school_id, route_id) WHERE route_id IS NOT NULL;
