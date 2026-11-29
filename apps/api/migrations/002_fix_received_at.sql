-- Server-assigned receive time for each fix. The freshness signal a guardian
-- sees must come from when the server last heard from the bus, not the device
-- clock (captured_at), which is spoofable and skews with device time.
ALTER TABLE location_fixes
  ADD COLUMN received_at timestamptz NOT NULL DEFAULT now();
