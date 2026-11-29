-- Server-assigned receive time for each fix. The freshness signal a guardian
-- sees must come from when the server last heard from the bus, not the device
-- clock (captured_at), which is spoofable and skews with device time.
-- Note: on a populated table this volatile default forces a full rewrite under
-- an exclusive lock; the migration runner (#18) should backfill-then-constrain.
-- The pilot table is empty, so this applies cleanly today.
ALTER TABLE location_fixes
  ADD COLUMN received_at timestamptz NOT NULL DEFAULT now();
