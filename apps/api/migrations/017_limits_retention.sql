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

-- Write budgets for location ingest and guardian polling (#19, #98), one row per trip, device or
-- user. available_at is when the next request would be on schedule (GCRA: one per second, with a
-- burst of 30). Losing it in a crash only resets the budgets, so the table is not WAL-logged.
CREATE UNLOGGED TABLE ingest_budgets (
  school_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('crew', 'trip', 'device', 'guardian')),
  subject text NOT NULL,
  available_at timestamptz NOT NULL,
  PRIMARY KEY (school_id, kind, subject)
);

-- When a trip went active, so a device is not called silent in the first 10 minutes of a trip
-- (#98). Trips already running at rollout take the time of their trip_started notification, or
-- now when there is none.
ALTER TABLE trips ADD COLUMN started_at timestamptz;
UPDATE trips t SET started_at = coalesce((
  SELECT min(o.created_at) FROM notification_outbox o
  WHERE o.school_id = t.school_id AND o.trip_id = t.id AND o.kind = 'trip_started'
), now()) WHERE t.status = 'active';

-- Retention purge (#107) walks both location stores by receive time.
CREATE INDEX location_fixes_received ON location_fixes (received_at);
CREATE INDEX vehicle_positions_received ON vehicle_positions (received_at);
