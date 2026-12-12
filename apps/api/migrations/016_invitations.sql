-- Invitations and first sign-in (ADR 0014, #134). A dispatcher invites a parent (for one student and
-- one phone from the roster) or a crew member (by name). The school gives the person a one-time
-- code; they sign in with the identity provider and enter it. Claiming maps their login to a
-- Traqbus user and grants the membership and guardian link in one transaction. Nothing is linked
-- on phone number or email alone, and an unmapped login never gets access by itself.
CREATE TABLE invitations (
  school_id text NOT NULL REFERENCES schools(id),
  id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('guardian', 'crew')),
  -- A parent invite is for one student and the phone the school has for that student's guardian.
  student_id text,
  phone text CHECK (phone ~ '^\+91[6-9][0-9]{9}$'),
  -- Who it is for, as the school wrote it; becomes the member's display name on claim.
  name text CHECK (char_length(name) BETWEEN 1 AND 80),
  -- Only an HMAC-SHA256 of the code, keyed by a secret outside the database (INVITE_CODE_KEY), is
  -- stored; the code is shown once, when the invite is made.
  code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  created_by text NOT NULL,
  creator_role text GENERATED ALWAYS AS ('dispatcher'::text) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  claimed_at timestamptz,
  claimed_by text,
  revoked_at timestamptz,
  revoked_by text,
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id),
  FOREIGN KEY (school_id, created_by, creator_role) REFERENCES school_members(school_id, user_id, role),
  CHECK ((role = 'guardian') = (student_id IS NOT NULL AND phone IS NOT NULL)),
  CHECK (role <> 'crew' OR name IS NOT NULL),
  CHECK (expires_at > created_at),
  CHECK ((claimed_at IS NULL) = (claimed_by IS NULL)),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CHECK (claimed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX invitations_pending ON invitations (school_id, student_id, phone) WHERE claimed_at IS NULL AND revoked_at IS NULL;

-- A name the school office sees for a member (crew picker, invite list). Not used for access.
ALTER TABLE school_members ADD COLUMN display_name text CHECK (char_length(display_name) BETWEEN 1 AND 80);

-- An invitation is claimed or revoked once, and never rewritten or deleted.
CREATE FUNCTION invitations_keep_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'invitations are kept'; END IF;
  IF (OLD.claimed_at IS NOT NULL OR OLD.revoked_at IS NOT NULL) AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'a claimed or revoked invitation is final';
  END IF;
  IF (NEW.school_id, NEW.id, NEW.role, NEW.student_id, NEW.phone, NEW.name, NEW.code_hash, NEW.created_by, NEW.created_at, NEW.expires_at)
     IS DISTINCT FROM (OLD.school_id, OLD.id, OLD.role, OLD.student_id, OLD.phone, OLD.name, OLD.code_hash, OLD.created_by, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'an invitation''s terms do not change';
  END IF;
  IF NEW.claimed_at IS NOT NULL THEN NEW.claimed_at := now(); END IF;
  IF NEW.revoked_at IS NOT NULL THEN NEW.revoked_at := now(); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invitations_keep_record BEFORE UPDATE OR DELETE ON invitations
  FOR EACH ROW EXECUTE FUNCTION invitations_keep_record();

-- The API's database role may add and restore parents and crew (claiming an invitation), never
-- school office staff: dispatchers are created and restored by an operator (the table owner).
CREATE FUNCTION school_members_runtime_limits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_has_role(current_user, (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'MEMBER') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND NEW.role = 'dispatcher' THEN
    RAISE EXCEPTION 'school office staff are added by an operator';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.role = 'dispatcher' AND OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL THEN
    RAISE EXCEPTION 'school office staff are restored by an operator';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER school_members_runtime_limits BEFORE INSERT OR UPDATE ON school_members
  FOR EACH ROW EXECUTE FUNCTION school_members_runtime_limits();

-- Same rule for logins: the API role may detach one (and holds UPDATE for the claim's FOR SHARE),
-- never re-enable it.
CREATE FUNCTION identities_runtime_limits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_has_role(current_user, (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'MEMBER') THEN RETURN NEW; END IF;
  IF OLD.disabled_at IS NOT NULL AND NEW.disabled_at IS NULL THEN
    RAISE EXCEPTION 'a detached login is re-enabled by an operator';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER identities_runtime_limits BEFORE UPDATE ON identities
  FOR EACH ROW EXECUTE FUNCTION identities_runtime_limits();

-- The API role removes a guardian's links only while that guardian is removed from the school
-- (re-invited for one child, ADR 0014).
CREATE FUNCTION guardian_links_runtime_limits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_has_role(current_user, (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'MEMBER') THEN RETURN OLD; END IF;
  IF NOT EXISTS (SELECT 1 FROM school_members m WHERE m.school_id = OLD.school_id AND m.user_id = OLD.guardian_id
                 AND m.role = 'guardian' AND m.revoked_at IS NOT NULL) THEN
    RAISE EXCEPTION 'links of an active guardian are removed by an operator';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER guardian_links_runtime_limits BEFORE DELETE ON guardian_links
  FOR EACH ROW EXECUTE FUNCTION guardian_links_runtime_limits();
