-- AIS-140 units identify only by IMEI, so a school must not be able to claim another school's
-- unit just by typing its IMEI first (its positions would flow to the wrong school). A unit
-- added from the admin app stays pending until a Traqbus operator activates it after checking
-- the installation certificate; the gateway refuses pending units. Vendor-feed and other
-- devices prove possession with their secret and are active at once. The runtime role cannot
-- set activated_at (no grant): activation is an operator action (scripts/activate-device.mjs).
ALTER TABLE tracking_devices ADD COLUMN activated_at timestamptz;
UPDATE tracking_devices SET activated_at = now();
