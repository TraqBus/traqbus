-- AIS-140 units identify only by IMEI, so a school must not be able to claim another school's
-- unit just by typing its IMEI first (its positions would flow to the wrong school). A unit
-- added from the admin app stays pending until a Traqbus operator activates it after checking
-- the installation certificate; the gateway refuses pending units. Vendor-feed and other
-- devices prove possession with their secret and are active at once. The runtime role cannot
-- set activated_at (no grant): activation is an operator action (scripts/activate-device.mjs).
ALTER TABLE tracking_devices ADD COLUMN activated_at timestamptz;
UPDATE tracking_devices SET activated_at = now();

-- The runtime role inserts devices with a column list that excludes activated_at (see the grant),
-- so it can never activate anything itself. This trigger activates the kinds that prove
-- possession with a secret; AIS-140 stays NULL unless an operator sets it.
CREATE FUNCTION tracking_devices_activate_secret_kinds() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.activated_at IS NULL AND NEW.kind <> 'ais140' THEN NEW.activated_at := now(); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tracking_devices_activate_secret_kinds BEFORE INSERT ON tracking_devices
  FOR EACH ROW EXECUTE FUNCTION tracking_devices_activate_secret_kinds();
