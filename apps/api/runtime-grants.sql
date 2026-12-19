-- Least-privilege grants for the API runtime role. The single source of truth: staging and
-- production apply this file as the schema owner after migrating, and the integration
-- tests run the API under exactly these grants. Replace traqbus_runtime with the role name.
-- Add a line here in the same PR as any migration that adds a table the API touches.
GRANT USAGE ON SCHEMA public TO traqbus_runtime;
GRANT SELECT ON schools, school_members, students, guardian_links, identities, schema_migrations TO traqbus_runtime;
GRANT SELECT, INSERT ON trips, trip_students, location_fixes TO traqbus_runtime;
GRANT UPDATE (status, capture_session, final_sequence) ON trips TO traqbus_runtime;
GRANT SELECT ON vehicles, tracking_devices TO traqbus_runtime;
-- Dispatchers register vehicles and provision or revoke devices (#94). No DELETE: history stays.
GRANT INSERT, UPDATE (registration) ON vehicles TO traqbus_runtime;
GRANT INSERT (id, school_id, vehicle_id, kind, secret_sha256), UPDATE (revoked_at) ON tracking_devices TO traqbus_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON routes, route_stops, student_stops TO traqbus_runtime;
GRANT SELECT, INSERT, UPDATE ON trip_progress TO traqbus_runtime;
GRANT SELECT, INSERT, UPDATE ON guardian_alert_preferences TO traqbus_runtime;
GRANT SELECT, INSERT ON vehicle_positions TO traqbus_runtime;
GRANT UPDATE (last_seen_at) ON tracking_devices TO traqbus_runtime;
GRANT SELECT, INSERT ON device_events TO traqbus_runtime;
GRANT DELETE ON device_events TO traqbus_runtime; -- health purge only (kind = 'health' in the query)
GRANT SELECT, INSERT, DELETE ON gateway_captures TO traqbus_runtime;
GRANT USAGE ON SEQUENCE device_events_id_seq, gateway_captures_id_seq TO traqbus_runtime;
GRANT SELECT, INSERT ON attendance_events TO traqbus_runtime;
-- Roster import (ADR 0013): add students (never delete or renumber them) and their guardian phones.
GRANT INSERT (school_id, id, roster_number, name, class), UPDATE (name, class) ON students TO traqbus_runtime;
GRANT UPDATE (roster_key) ON schools TO traqbus_runtime;
GRANT SELECT, INSERT, DELETE ON guardian_contacts TO traqbus_runtime;
GRANT USAGE ON SEQUENCE attendance_events_id_seq TO traqbus_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON push_tokens TO traqbus_runtime;
GRANT SELECT, INSERT, UPDATE ON notification_outbox, notification_deliveries TO traqbus_runtime;
GRANT USAGE ON SEQUENCE notification_outbox_id_seq, notification_deliveries_id_seq TO traqbus_runtime;
-- Panic incidents (ADR 0011): opened and joined by the gateway, acknowledged and resolved by
-- dispatchers. No DELETE; a trigger keeps resolved incidents and acknowledgements unchanged.
GRANT SELECT, INSERT (school_id, id, vehicle_id, device_id, trip_id, latitude, longitude, last_latitude, last_longitude) ON panic_incidents TO traqbus_runtime;
GRANT UPDATE (presses, last_press_at, last_latitude, last_longitude, acknowledged_at, acknowledged_by, resolved_at, resolved_by, resolution, note) ON panic_incidents TO traqbus_runtime;
-- Invitations (ADR 0014): dispatchers create and revoke; a signed-in person claims one, which maps
-- their login and grants the membership and guardian link. No DELETE; a trigger keeps the record.
GRANT SELECT, INSERT (school_id, id, role, student_id, phone, name, code_hash, created_by, expires_at) ON invitations TO traqbus_runtime;
GRANT UPDATE (claimed_at, claimed_by, revoked_at, revoked_by) ON invitations TO traqbus_runtime;
GRANT INSERT (issuer, subject, user_id), UPDATE (disabled_at) ON identities TO traqbus_runtime; -- UPDATE: for FOR SHARE in the claim
-- revoked_by, revoke_reason, restored_*: a dispatcher removes or restores a parent or crew member (migration 022).
-- History of removals and undos: written and read, never changed (a trigger refuses it too).
GRANT SELECT, INSERT (school_id, user_id, role, kind, actor, reason) ON member_access_events TO traqbus_runtime;
GRANT USAGE ON SEQUENCE member_access_events_id_seq TO traqbus_runtime;
GRANT INSERT (school_id, user_id, role, display_name), UPDATE (revoked_at, revoked_by, revoke_reason, restored_at, restored_by, display_name) ON school_members TO traqbus_runtime;
-- DELETE: a removed parent re-invited for one child loses the links to the others (ADR 0014).
-- A trigger stops this role adding or restoring dispatchers (016_invitations.sql).
GRANT INSERT (school_id, student_id, guardian_id), DELETE ON guardian_links TO traqbus_runtime;
-- Trip exceptions (ADR 0015): cancel, delay and bus or crew swap on a trip. The audit trail is
-- insert-only (a trigger also refuses updates and deletes from any role).
GRANT UPDATE (cancelled_at, cancelled_by, cancel_reason, delay_minutes, delay_note, delay_reported_at, delay_reported_by,
  crew_id, vehicle_id, location_source) ON trips TO traqbus_runtime;
GRANT SELECT, INSERT ON trip_exception_events TO traqbus_runtime;
GRANT USAGE ON SEQUENCE trip_exception_events_id_seq TO traqbus_runtime;
-- Invite claim throttle (#194): an attempt is written first and deleted when the claim works.
GRANT SELECT, INSERT, DELETE ON invite_claim_failures TO traqbus_runtime;
-- Ingest and polling budgets (#19, #98): one row per trip, device or user, updated per request.
GRANT SELECT, INSERT, UPDATE ON ingest_budgets TO traqbus_runtime;
-- Set when a trip starts, so device health gives a new trip 10 minutes (#98).
GRANT UPDATE (started_at) ON trips TO traqbus_runtime;
-- Compliance profiles (ADR 0016): each save is a new revision; a trigger stops edits and deletes.
GRANT SELECT, INSERT (school_id, vehicle_id, recorded_by, documents, driver, attendant) ON vehicle_compliance_versions TO traqbus_runtime;
GRANT SELECT, INSERT (school_id, speed_limit_kmh) ON school_speed_limits TO traqbus_runtime;
GRANT UPDATE (ended_at) ON trips TO traqbus_runtime;
GRANT SELECT ON report_trip_windows TO traqbus_runtime;
-- Trip audit log (ADR 0016, #100): written only by SECURITY DEFINER triggers on trips,
-- attendance_events and panic_incidents. This role reads it and never inserts, updates or deletes.
GRANT SELECT ON trip_audit_log TO traqbus_runtime;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON trip_audit_log FROM traqbus_runtime;
-- Cancel reason for parents, the office ending a running trip, and the silent crew phone flag (migration 025).
GRANT UPDATE (cancel_reason_code, ended_by, end_reason, signal_lost_at, last_fix_at) ON trips TO traqbus_runtime;
-- School operations (029).
GRANT UPDATE (name, address, phone, emergency_phone, session_name, session_start, session_end) ON schools TO traqbus_runtime;
GRANT UPDATE (capacity, active, route_id) ON vehicles TO traqbus_runtime;
GRANT SELECT, INSERT (school_id, id, kind, name, phone, emergency_name, emergency_phone, vehicle_id, user_id, active),
  UPDATE (kind, name, phone, emergency_name, emergency_phone, vehicle_id, user_id, active, updated_at) ON staff TO traqbus_runtime;
GRANT SELECT, INSERT (school_id, user_id, service_date) ON crew_checkins TO traqbus_runtime;
GRANT SELECT, INSERT (school_id, id, trip_id, vehicle_id, reported_by, category, note), UPDATE (resolved_at, resolved_by) ON vehicle_issues TO traqbus_runtime;
GRANT SELECT, INSERT (school_id, id, guardian_id, student_id, category, body),
  UPDATE (status, response, responded_by, first_response_at, resolved_at) ON complaints TO traqbus_runtime;
GRANT SELECT, INSERT ON announcements, announcement_recipients TO traqbus_runtime;
GRANT SELECT, INSERT, DELETE ON files TO traqbus_runtime;
GRANT SELECT, INSERT, UPDATE (value, closed_at) ON trip_alerts TO traqbus_runtime;
GRANT USAGE ON SEQUENCE trip_alerts_id_seq TO traqbus_runtime;
-- Must-haves (030). plan and office_role are set by an operator only (scripts/office.mjs).
GRANT UPDATE (push_off) ON schools TO traqbus_runtime;
GRANT SELECT, INSERT (school_id, id, route_id, stop_id, use_stop_id, from_date, to_date, note, created_by), UPDATE (cancelled_at) ON route_changes TO traqbus_runtime;
GRANT SELECT, INSERT, UPDATE (name), DELETE ON holidays TO traqbus_runtime;
GRANT SELECT, INSERT (school_id, student_id, day, told_by), DELETE ON student_absences TO traqbus_runtime;
GRANT SELECT, INSERT, UPDATE (due_on, note, done_on) ON vehicle_services TO traqbus_runtime;
GRANT INSERT (faults), UPDATE (faults) ON crew_checkins TO traqbus_runtime;
-- Taking back a scheduled message; the API checks its time has not come.
GRANT DELETE ON announcement_recipients TO traqbus_runtime;
GRANT UPDATE (send_at), DELETE ON announcements TO traqbus_runtime; -- UPDATE: for FOR UPDATE
