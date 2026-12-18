-- Audit log gaps (ADR 0017, compliance 9): who published a trip, its planned start, the trip it
-- was copied from, the dispatcher who ended a trip from the office (ended_by, 025), and tracker changes. Older rows keep their shorter event; the hash covers each
-- row's own canonical text, so verification is unchanged.
ALTER TABLE trips ADD COLUMN published_by text CHECK (char_length(published_by) BETWEEN 1 AND 200);

ALTER TABLE trip_audit_log DROP CONSTRAINT trip_audit_log_kind_check;
ALTER TABLE trip_audit_log ADD CONSTRAINT trip_audit_log_kind_check CHECK (kind IN ('trip.publish', 'trip.start',
  'trip.end', 'trip.cancel', 'trip.status', 'attendance', 'panic.open', 'panic.acknowledge', 'panic.resolve',
  'device.add', 'device.activate', 'device.revoke'));

CREATE OR REPLACE FUNCTION trip_audit_trips() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO trip_audit_log (school_id, kind, trip_id, event) VALUES (NEW.school_id, 'trip.publish', NEW.id,
      jsonb_build_object('crewId', NEW.crew_id, 'serviceDate', NEW.service_date, 'vehicleId', NEW.vehicle_id,
        'routeId', NEW.route_id, 'locationSource', NEW.location_source, 'status', NEW.status,
        'publishedBy', NEW.published_by, 'plannedStart', NEW.planned_start, 'repeatedFrom', NEW.repeated_from));
  ELSE
    INSERT INTO trip_audit_log (school_id, kind, trip_id, event) VALUES (NEW.school_id,
      CASE NEW.status WHEN 'active' THEN 'trip.start' WHEN 'completed' THEN 'trip.end' WHEN 'cancelled' THEN 'trip.cancel' ELSE 'trip.status' END,
      NEW.id, jsonb_build_object('crewId', NEW.crew_id, 'from', OLD.status, 'to', NEW.status, 'finalSequence', NEW.final_sequence,
        'endedBy', NEW.ended_by));
  END IF;
  RETURN NULL;
END $$;

-- Trackers: added to a bus, activated by an operator, revoked. No secret is logged.
CREATE FUNCTION trip_audit_devices() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO trip_audit_log (school_id, kind, event) VALUES (NEW.school_id, 'device.add',
      jsonb_build_object('deviceId', NEW.id, 'vehicleId', NEW.vehicle_id, 'deviceKind', NEW.kind, 'activated', NEW.activated_at IS NOT NULL));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.activated_at IS NULL AND NEW.activated_at IS NOT NULL THEN
    INSERT INTO trip_audit_log (school_id, kind, event) VALUES (NEW.school_id, 'device.activate',
      jsonb_build_object('deviceId', NEW.id, 'vehicleId', NEW.vehicle_id));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    INSERT INTO trip_audit_log (school_id, kind, event) VALUES (NEW.school_id, 'device.revoke',
      jsonb_build_object('deviceId', NEW.id, 'vehicleId', NEW.vehicle_id));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trip_audit_devices AFTER INSERT OR UPDATE OF activated_at, revoked_at ON tracking_devices
  FOR EACH ROW EXECUTE FUNCTION trip_audit_devices();

-- Same hardening as 019: run as the owner, pinned search path, not callable by others.
-- CREATE OR REPLACE resets SECURITY DEFINER and the search path, so both are set again.
ALTER FUNCTION trip_audit_trips() SECURITY DEFINER;
ALTER FUNCTION trip_audit_devices() SECURITY DEFINER;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['trip_audit_trips', 'trip_audit_devices'] LOOP
    EXECUTE format('ALTER FUNCTION %I() SET search_path = pg_catalog, %I, pg_temp', f, current_schema());
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I() FROM PUBLIC', f);
  END LOOP;
END $$;
