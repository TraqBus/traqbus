-- Roster CSV import (#116, ADR 0013). Guardian phone numbers from the school's roster, kept per
-- student until the invitation flow (#134) turns them into invitations. A contact is not a login
-- and grants no access: only an accepted invitation creates a guardian link.
CREATE TABLE guardian_contacts (
  school_id text NOT NULL,
  student_id text NOT NULL,
  phone text NOT NULL CHECK (phone ~ '^\+91[6-9][0-9]{9}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, student_id, phone),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

-- How the school's students are matched on import (ADR 0013), fixed by its first import.
-- A file that uses another key would make every student look new, so it is refused.
ALTER TABLE schools ADD COLUMN roster_key text CHECK (roster_key IN ('admission', 'class_roll', 'roll'));
