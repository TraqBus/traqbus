-- Our user ids are ours. An identity provider's subject is mapped to an internal user id,
-- so switching providers (Clerk today; Zitadel, Keycloak or Better Auth later) adds rows
-- here instead of rewriting school_members, guardian_links and trips.
CREATE TABLE identities (
  issuer text NOT NULL,
  subject text NOT NULL,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Detach a lost or compromised login without touching the user's memberships.
  disabled_at timestamptz,
  PRIMARY KEY (issuer, subject),
  -- One login per user per provider; merging accounts is an explicit admin action.
  UNIQUE (issuer, user_id)
);
