-- Push notifications. Tokens belong to our internal user id; a token registered again by
-- another user moves to that user (a shared or handed-down phone).
CREATE TABLE push_tokens (
  token text PRIMARY KEY CHECK (length(token) BETWEEN 1 AND 256),
  user_id text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_tokens_user ON push_tokens (user_id);

-- Transactional outbox: an event is written in the same transaction as the trip change, so
-- a notification is never lost to a crash and never sent for a change that rolled back.
-- One row per (trip, kind) makes repeated start/end calls idempotent.
CREATE TABLE notification_outbox (
  id bigserial PRIMARY KEY,
  school_id text NOT NULL,
  trip_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('trip_started', 'trip_ended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  UNIQUE (school_id, trip_id, kind),
  FOREIGN KEY (school_id, trip_id) REFERENCES trips (school_id, id)
);
CREATE INDEX notification_outbox_due ON notification_outbox (next_attempt_at) WHERE sent_at IS NULL;
