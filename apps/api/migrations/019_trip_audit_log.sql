-- Tamper-evident trip audit log (#100, ADR 0016). Every trip lifecycle event (publish, start,
-- end, cancel or other status change, boarding mark, panic opened, acknowledged, resolved) adds a
-- row to its school's hash chain: hash = sha256(prev_hash || canonical), where canonical is the
-- row's own JSON (school, sequence, kind, trip, time, event). Changing, removing or reordering a
-- row breaks every later link; compliance/audit.ts and scripts/verify-audit.mjs find the first one.
-- Rows are written by triggers on the source tables, so no code path can forget to log.
CREATE TABLE trip_audit_log (
  school_id text NOT NULL REFERENCES schools(id),
  seq bigint NOT NULL CHECK (seq >= 1),
  kind text NOT NULL CHECK (kind IN ('trip.publish', 'trip.start', 'trip.end', 'trip.cancel', 'trip.status',
    'attendance', 'panic.open', 'panic.acknowledge', 'panic.resolve')),
  trip_id uuid,
  recorded_at timestamptz NOT NULL,
  event jsonb NOT NULL CHECK (jsonb_typeof(event) = 'object'),
  canonical text NOT NULL,
  prev_hash text NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (school_id, seq)
);
CREATE INDEX trip_audit_log_trip ON trip_audit_log (school_id, trip_id, seq) WHERE trip_id IS NOT NULL;

-- Sequence, time, link and hash are always computed here, never taken from the caller. One
-- school's events are chained one at a time (a transaction-scoped advisory lock), so two
-- concurrent writers cannot both link to the same previous row.
CREATE FUNCTION trip_audit_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  last_seq bigint;
  last_hash text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('trip_audit_log:' || NEW.school_id, 0));
  SELECT seq, hash INTO last_seq, last_hash FROM trip_audit_log
    WHERE school_id = NEW.school_id ORDER BY seq DESC LIMIT 1;
  NEW.seq := coalesce(last_seq, 0) + 1;
  NEW.prev_hash := coalesce(last_hash, repeat('0', 64));
  NEW.recorded_at := clock_timestamp();
  NEW.canonical := jsonb_build_object('schoolId', NEW.school_id, 'seq', NEW.seq, 'kind', NEW.kind, 'tripId', NEW.trip_id,
    'at', to_char(NEW.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'event', NEW.event)::text;
  NEW.hash := encode(sha256(convert_to(NEW.prev_hash || NEW.canonical, 'UTF8')), 'hex');
  RETURN NEW;
END $$;
CREATE TRIGGER trip_audit_chain BEFORE INSERT ON trip_audit_log FOR EACH ROW EXECUTE FUNCTION trip_audit_chain();

-- Append only, for every role. A correction is a new event, never an edit.
CREATE FUNCTION trip_audit_keep() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the trip audit log is append only';
END $$;
CREATE TRIGGER trip_audit_keep BEFORE UPDATE OR DELETE ON trip_audit_log FOR EACH ROW EXECUTE FUNCTION trip_audit_keep();
CREATE TRIGGER trip_audit_keep_truncate BEFORE TRUNCATE ON trip_audit_log FOR EACH STATEMENT EXECUTE FUNCTION trip_audit_keep();

-- Trips: publish, and every status change (start, end; cancel once trips can be cancelled).
CREATE FUNCTION trip_audit_trips() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO trip_audit_log (school_id, kind, trip_id, event) VALUES (NEW.school_id, 'trip.publish', NEW.id,
      jsonb_build_object('crewId', NEW.crew_id, 'serviceDate', NEW.service_date, 'vehicleId', NEW.vehicle_id,
        'routeId', NEW.route_id, 'locationSource', NEW.location_source, 'status', NEW.status));
  ELSE
    INSERT INTO trip_audit_log (school_id, kind, trip_id, event) VALUES (NEW.school_id,
      CASE NEW.status WHEN 'active' THEN 'trip.start' WHEN 'completed' THEN 'trip.end' WHEN 'cancelled' THEN 'trip.cancel' ELSE 'trip.status' END,
      NEW.id, jsonb_build_object('crewId', NEW.crew_id, 'from', OLD.status, 'to', NEW.status, 'finalSequence', NEW.final_sequence));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trip_audit_trips_insert AFTER INSERT ON trips FOR EACH ROW EXECUTE FUNCTION trip_audit_trips();
CREATE TRIGGER trip_audit_trips_status AFTER UPDATE OF status ON trips FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION trip_audit_trips();

-- Boarding marks (ADR 0012).
CREATE FUNCTION trip_audit_attendance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO trip_audit_log (school_id, kind, trip_id, event) VALUES (NEW.school_id, 'attendance', NEW.trip_id,
    jsonb_build_object('studentId', NEW.student_id, 'mark', NEW.kind, 'source', NEW.source, 'recordedAt', NEW.recorded_at,
      'recordedBy', NEW.recorded_by, 'clientEventId', NEW.client_event_id));
  RETURN NULL;
END $$;
CREATE TRIGGER trip_audit_attendance AFTER INSERT ON attendance_events FOR EACH ROW EXECUTE FUNCTION trip_audit_attendance();

-- Panic incidents (ADR 0011): opened, acknowledged, resolved. Repeated presses joining an open
-- incident are not logged here; they stay in device_events.
CREATE FUNCTION trip_audit_panic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO trip_audit_log (school_id, kind, trip_id, event) VALUES (NEW.school_id, 'panic.open', NEW.trip_id,
      jsonb_build_object('incidentId', NEW.id, 'vehicleId', NEW.vehicle_id, 'deviceId', NEW.device_id));
  ELSIF OLD.resolved_at IS NULL AND NEW.resolved_at IS NOT NULL THEN
    INSERT INTO trip_audit_log (school_id, kind, trip_id, event) VALUES (NEW.school_id, 'panic.resolve', NEW.trip_id,
      jsonb_build_object('incidentId', NEW.id, 'by', NEW.resolved_by, 'resolution', NEW.resolution, 'acknowledgedBy', NEW.acknowledged_by));
  ELSE
    INSERT INTO trip_audit_log (school_id, kind, trip_id, event) VALUES (NEW.school_id, 'panic.acknowledge', NEW.trip_id,
      jsonb_build_object('incidentId', NEW.id, 'by', NEW.acknowledged_by));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trip_audit_panic_insert AFTER INSERT ON panic_incidents FOR EACH ROW EXECUTE FUNCTION trip_audit_panic();
CREATE TRIGGER trip_audit_panic_update AFTER UPDATE ON panic_incidents FOR EACH ROW
  WHEN ((OLD.acknowledged_at IS NULL AND NEW.acknowledged_at IS NOT NULL) OR (OLD.resolved_at IS NULL AND NEW.resolved_at IS NOT NULL))
  EXECUTE FUNCTION trip_audit_panic();

-- The writers run as the migration owner (SECURITY DEFINER), so the runtime role needs no INSERT
-- on trip_audit_log and cannot add a row of its own choosing; it can only cause one by changing
-- a trip, a boarding mark or an incident. The search path is pinned to this schema (then
-- pg_temp last) so a caller cannot shadow trip_audit_log with a table of its own.
ALTER FUNCTION trip_audit_trips() SECURITY DEFINER;
ALTER FUNCTION trip_audit_attendance() SECURITY DEFINER;
ALTER FUNCTION trip_audit_panic() SECURITY DEFINER;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['trip_audit_trips', 'trip_audit_attendance', 'trip_audit_panic', 'trip_audit_chain', 'trip_audit_keep'] LOOP
    EXECUTE format('ALTER FUNCTION %I() SET search_path = pg_catalog, %I, pg_temp', f, current_schema());
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I() FROM PUBLIC', f);
  END LOOP;
END $$;
