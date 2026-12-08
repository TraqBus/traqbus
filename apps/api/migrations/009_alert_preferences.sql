-- Each guardian chooses how early the bus-near alert comes (ADR 0010). Absent row = default.
CREATE TABLE guardian_alert_preferences (
  school_id text NOT NULL,
  guardian_id text NOT NULL,
  guardian_role text GENERATED ALWAYS AS ('guardian'::text) STORED,
  lead_minutes integer NOT NULL CHECK (lead_minutes IN (5, 10, 15, 20, 30)),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, guardian_id),
  FOREIGN KEY (school_id, guardian_id, guardian_role) REFERENCES school_members (school_id, user_id, role)
);
