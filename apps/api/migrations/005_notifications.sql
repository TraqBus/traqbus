-- Push notifications. Tokens belong to our internal user id. Registering a token that another
-- user held moves it (a handed-down phone); pending deliveries for the old owner then expire.
CREATE TABLE push_tokens (
  token text PRIMARY KEY CHECK (length(token) BETWEEN 1 AND 256),
  user_id text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_tokens_user ON push_tokens (user_id);

-- Transactional outbox: an event is written in the same transaction as the change that
-- caused it, so it is never lost to a crash and never sent for a rolled-back change.
-- dedupe_key makes repeated calls idempotent (e.g. 'trip_started:<trip>'); payload carries
-- event details such as a stop id for future bus-near alerts.
CREATE TABLE notification_outbox (
  id bigserial PRIMARY KEY,
  school_id text NOT NULL REFERENCES schools (id),
  kind text NOT NULL CHECK (kind IN ('trip_started', 'trip_ended')),
  dedupe_key text NOT NULL,
  trip_id uuid,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  fanned_out_at timestamptz,
  UNIQUE (school_id, dedupe_key),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips (school_id, id)
);
CREATE INDEX notification_outbox_pending ON notification_outbox (id) WHERE fanned_out_at IS NULL;

-- One row per recipient device, so a partial failure retries only the devices that failed.
-- A sender claims rows with a short lease and sends outside any transaction.
CREATE TABLE notification_deliveries (
  id bigserial PRIMARY KEY,
  outbox_id bigint NOT NULL REFERENCES notification_outbox (id),
  token text NOT NULL,
  user_id text NOT NULL,
  data jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'expired')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_error text,
  UNIQUE (outbox_id, token)
);
CREATE INDEX notification_deliveries_due ON notification_deliveries (next_attempt_at) WHERE status = 'pending';
