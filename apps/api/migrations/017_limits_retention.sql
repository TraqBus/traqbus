-- Abuse limits and location retention for the V1 pilot (#194, #19, #98, #107).

-- Invite code claims per login (#194). The counters live here, not in memory, so the limit holds
-- across API instances. A row is written before a code is checked and deleted again when the
-- claim succeeds, so parallel guesses from one login cannot all slip under the limit. Only a
-- SHA-256 of the login (issuer and subject) is kept. scripts/purge-locations.mjs drops rows
-- older than a day.
CREATE TABLE invite_claim_failures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_hash text NOT NULL CHECK (login_hash ~ '^[0-9a-f]{64}$'),
  failed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX invite_claim_failures_login_time ON invite_claim_failures (login_hash, failed_at);
CREATE INDEX invite_claim_failures_time ON invite_claim_failures (failed_at);
