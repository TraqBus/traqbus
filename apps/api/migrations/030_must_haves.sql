-- The rest of the must-have list (ADR 0019): office roles and plan seats, temporary route changes,
-- school notification settings, holidays, scheduled messages, absences told by parents, vehicle
-- service dates and the crew's vehicle check. Every column added here is nullable or has a constant
-- default, so no table is rewritten and the previous API version keeps working during a rollout.

-- What an office account may do. Everyone in an office today keeps full access.
ALTER TABLE school_members ADD COLUMN office_role text NOT NULL DEFAULT 'admin' CHECK (office_role IN ('admin', 'transport', 'viewer'));
-- The plan decides how many office accounts an operator may add (scripts/office.mjs).
ALTER TABLE schools ADD COLUMN plan text CHECK (plan IN ('essential', 'pro', 'enterprise'));
-- Parent pushes this school has turned off. Safety pushes are not in the list, so they cannot be.
ALTER TABLE schools ADD COLUMN push_off text[] NOT NULL DEFAULT '{}'
  CHECK (push_off <@ ARRAY['trip_started', 'trip_ended', 'student_boarded', 'student_dropped', 'student_absent']);

-- A change for some days: one stop is not served (with another to use, if any), or only a note.
CREATE TABLE route_changes (
  school_id text NOT NULL REFERENCES schools(id),
  id uuid NOT NULL,
  route_id text NOT NULL,
  stop_id text,
  use_stop_id text,
  from_date date NOT NULL,
  to_date date NOT NULL,
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (school_id, route_id) REFERENCES routes(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, route_id, stop_id) REFERENCES route_stops(school_id, route_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, route_id, use_stop_id) REFERENCES route_stops(school_id, route_id, id) ON DELETE SET NULL (use_stop_id),
  CHECK (to_date >= from_date AND to_date - from_date <= 92),
  CHECK (use_stop_id IS NULL OR (stop_id IS NOT NULL AND use_stop_id <> stop_id))
);
CREATE INDEX route_changes_current ON route_changes (school_id, route_id, to_date) WHERE cancelled_at IS NULL;

-- The stop a child uses on a day: the usual one, the replacement, or null when it is not served.
CREATE FUNCTION stop_on(school text, route text, stop text, day date) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN c.id IS NULL THEN stop ELSE c.use_stop_id END
  FROM (SELECT 1) one LEFT JOIN LATERAL (
    SELECT id, use_stop_id FROM route_changes r
    WHERE r.school_id = school AND r.route_id = route AND r.stop_id = stop AND r.cancelled_at IS NULL AND day BETWEEN r.from_date AND r.to_date
    ORDER BY r.created_at DESC, r.id LIMIT 1) c ON true
$$;

CREATE TABLE holidays (
  school_id text NOT NULL REFERENCES schools(id),
  day date NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  PRIMARY KEY (school_id, day)
);

ALTER TABLE announcements ADD COLUMN send_at timestamptz;
ALTER TABLE announcements DROP CONSTRAINT announcements_kind_check;
ALTER TABLE announcements ADD CONSTRAINT announcements_kind_check CHECK (kind IN ('general', 'emergency', 'route_change', 'holiday'));
ALTER TABLE complaints DROP CONSTRAINT complaints_category_check;
ALTER TABLE complaints ADD CONSTRAINT complaints_category_check CHECK (category IN ('late', 'driving', 'behaviour', 'bus', 'app', 'other', 'stop_change'));

-- A parent saying their child will not ride that day. It never marks attendance: the crew does.
CREATE TABLE student_absences (
  school_id text NOT NULL,
  student_id text NOT NULL,
  day date NOT NULL,
  told_by text NOT NULL,
  told_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, student_id, day),
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id)
);
CREATE INDEX student_absences_day ON student_absences (school_id, day);

CREATE TABLE vehicle_services (
  school_id text NOT NULL,
  id uuid NOT NULL,
  vehicle_id text NOT NULL,
  due_on date NOT NULL,
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 200),
  done_on date,
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (school_id, vehicle_id) REFERENCES vehicles(school_id, id)
);
CREATE INDEX vehicle_services_vehicle ON vehicle_services (school_id, vehicle_id, due_on);

-- What the crew found wrong in the check before the first trip. Empty: checked, all fine. Null: not asked.
ALTER TABLE crew_checkins ADD COLUMN faults text[]
  CHECK (faults <@ ARRAY['brakes', 'tyres', 'lights', 'doors', 'first_aid', 'extinguisher']);
