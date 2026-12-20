import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { takeIngestSlot } from '../ingest-limits.ts';
import { sameFix, type Fix, type SchoolActor } from './trip.ts';

type Status = 'scheduled' | 'active' | 'completed' | 'cancelled';
export type LocationSource = 'phone' | 'device';
type TripRow = { vehicle_id: string | null; status: Status; capture_session: string | null; final_sequence: string | null;
  ended_by: string | null };
type FixRow = {
  sequence: string;
  latitude: number;
  longitude: number;
  captured_at: string;
};

function toFix(row: FixRow): Fix {
  return {
    sequence: Number(row.sequence),
    latitude: row.latitude,
    longitude: row.longitude,
    capturedAt: Number(row.captured_at),
  };
}

// A guardian's location is fresh only if the server received a recent fix recently. The threshold
// is ~3 missed 10-second samples; tune it once real freshness targets exist (#14).
const STALE_AFTER_MS = 30_000;
// A fix captured within this long clears the silent-phone flag (generous for phone clock skew).
const RECOVERED_CAPTURE_AGE_MS = 120_000;
// How old a phone position is. Normally the time since it arrived, so a phone clock that is a little
// wrong does not matter. A position captured longer ago than the skew allowance is a replay from a
// dead zone and counts from its capture, so it is never shown as live.
// shortcut: a phone clock more than 2 minutes slow always shows as delayed, send the phone's own clock with each fix if it happens
export const PHONE_AGE_MS = `greatest(0, (extract(epoch FROM (now() - received_at)) * 1000)::bigint,
  CASE WHEN captured_at < (extract(epoch FROM now()) * 1000)::bigint - ${RECOVERED_CAPTURE_AGE_MS}
    THEN (extract(epoch FROM now()) * 1000)::bigint - captured_at END)`;
type Freshness = 'fresh' | 'stale' | 'unavailable' | 'completed';
// name and class (ADR 0017) go only to the office and to the child's own guardians.
type Student = { studentId: string; rosterNumber: string; name: string | null; class: string | null };
function freshnessOf(status: Status, ageMs: number | null): Freshness {
  if (status === 'completed') return 'completed';
  if (status !== 'active' || ageMs === null) return 'unavailable';
  return ageMs <= STALE_AFTER_MS ? 'fresh' : 'stale';
}

export class TripProblem extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Starts and swaps lock the destination vehicle before reading its occupancy.
export async function requireAvailableBus(client: PoolClient, schoolId: string, tripId: string, vehicleId: string) {
  await client.query('SELECT id FROM vehicles WHERE school_id = $1 AND id = $2 FOR NO KEY UPDATE', [schoolId, vehicleId]);
  const busy = await client.query(
    "SELECT 1 FROM trips WHERE school_id = $1 AND vehicle_id = $2 AND id <> $3 AND status = 'active' LIMIT 1",
    [schoolId, vehicleId, tripId]);
  if (busy.rowCount) throw new TripProblem(409, 'Bus is already on another running trip');
}

export function postgresTrips(pool: Pool) {
  // Notification events commit or roll back with the trip change (transactional outbox).
  async function enqueue(client: PoolClient, schoolId: string, tripId: string, kind: 'trip_started' | 'trip_ended') {
    await client.query(
      `INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key) VALUES ($1, $2, $3, $4)
       ON CONFLICT (school_id, dedupe_key) DO NOTHING`,
      [schoolId, tripId, kind, `${kind}:${tripId}`],
    );
  }

  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let rollbackFailure: Error | undefined;
    try {
      await client.query('BEGIN');
      const value = await work(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        rollbackFailure = rollbackError as Error;
      }
      throw error;
    } finally {
      client.release(rollbackFailure);
    }
  }

  function requireRole(actor: SchoolActor, role: SchoolActor['role']): void {
    if (actor.role !== role) throw new TripProblem(403, 'Action not allowed');
  }

  // Lock only the assigned trip to serialize start, fixes and end.
  async function assignedTrip(client: PoolClient, actor: SchoolActor, tripId: string) {
    requireRole(actor, 'crew');
    const { rows } = await client.query<TripRow>(
      `SELECT t.status, t.capture_session, t.final_sequence, t.vehicle_id, t.ended_by
       FROM trips t JOIN school_members member
         ON (member.school_id, member.user_id, member.role) = (t.school_id, t.crew_id, t.crew_role)
       WHERE t.school_id = $1 AND t.id = $2 AND t.crew_id = $3
         AND member.revoked_at IS NULL FOR UPDATE OF t`,
      [actor.schoolId, tripId, actor.userId],
    );
    if (!rows[0]) throw new TripProblem(404, 'Trip not found');
    return rows[0];
  }

  return {
    async allowActorRequest(actor: SchoolActor, kind: 'guardian' | 'crew') {
      return takeIngestSlot(pool, actor.schoolId, kind, actor.userId);
    },

    // Role-scoped discovery of trips on a date: one row per trip. A dispatcher
    // sees the school's trips, a crew member the ones assigned to them, a guardian
    // the trips carrying a student they are linked to, with those students
    // aggregated into studentIds (empty for dispatcher and crew). Every role sees a reported delay
    // while the trip is scheduled or running (ADR 0015); dispatchers and crew also see who and which
    // bus is assigned, and dispatchers the cancel reason.
    async listForDate(actor: SchoolActor, serviceDate: string) {
      const { rows } = await pool.query<{ tripId: string; status: Status; studentIds: string[]; crewId: string; vehicleId: string | null;
        registration: string | null; locationSource: LocationSource; delayMinutes: number | null; delayNote: string | null;
        delayReportedAt: Date | null; cancelReason: string | null; cancelReasonCode: string | null; signalLost: boolean; studentCount: number | null; routeName: string | null; crewName: string | null;
        plannedStart: string | null }>(
        `SELECT t.id AS "tripId", t.status, t.crew_id AS "crewId", t.vehicle_id AS "vehicleId",
                v.registration AS registration,
                t.location_source AS "locationSource", t.delay_minutes AS "delayMinutes", t.delay_note AS "delayNote",
                t.delay_reported_at AS "delayReportedAt", t.cancel_reason AS "cancelReason", t.cancel_reason_code AS "cancelReasonCode",
                (t.status = 'active' AND t.signal_lost_at IS NOT NULL) AS "signalLost",
                to_char(t.planned_start, 'HH24:MI') AS "plannedStart",
                coalesce(array_agg(linked.student_id ORDER BY linked.student_id)
                           FILTER (WHERE linked.student_id IS NOT NULL), ARRAY[]::text[]) AS "studentIds",
                -- Staff see how many students ride; a guardian sees only their own children.
                CASE WHEN member.role = 'guardian' THEN NULL ELSE
                  (SELECT count(*)::int FROM trip_students c WHERE (c.school_id, c.trip_id) = (t.school_id, t.id)) END AS "studentCount",
                r.name AS "routeName",
                CASE WHEN member.role = 'guardian' THEN NULL ELSE crew.display_name END AS "crewName"
         FROM school_members member
         JOIN trips t ON t.school_id = member.school_id
         LEFT JOIN LATERAL (
           SELECT roster.student_id
           FROM trip_students roster
           JOIN guardian_links link ON (link.school_id, link.student_id) = (roster.school_id, roster.student_id)
           WHERE (roster.school_id, roster.trip_id) = (t.school_id, t.id)
             AND link.guardian_id = member.user_id AND member.role = 'guardian'
         ) linked ON true
         LEFT JOIN routes r ON (r.school_id, r.id) = (t.school_id, t.route_id)
         LEFT JOIN school_members crew ON (crew.school_id, crew.user_id, crew.role) = (t.school_id, t.crew_id, 'crew')
         LEFT JOIN vehicles v ON (v.school_id, v.id) = (t.school_id, t.vehicle_id)
         WHERE member.school_id = $1 AND member.user_id = $2 AND member.role = $3
           AND member.revoked_at IS NULL AND t.service_date = $4::date
           AND (member.role = 'dispatcher'
             OR (member.role = 'crew' AND t.crew_id = member.user_id)
             OR linked.student_id IS NOT NULL)
         GROUP BY t.school_id, t.id, t.status, t.planned_start, member.role, r.name, crew.display_name, v.registration
         ORDER BY t.planned_start NULLS LAST, t.id`,
        [actor.schoolId, actor.userId, actor.role, serviceDate],
      );
      return rows.map(r => {
        const delay = r.delayMinutes !== null && r.delayReportedAt && (r.status === 'scheduled' || r.status === 'active')
          ? { minutes: r.delayMinutes, reportedAt: r.delayReportedAt.toISOString(), ...(actor.role === 'guardian' ? {} : { note: r.delayNote }) }
          : null;
        const base = { tripId: r.tripId, status: r.status, studentIds: r.studentIds, delay,
          studentCount: r.studentCount, routeName: r.routeName, crewName: r.crewName, vehicleRegistration: r.registration,
          plannedStart: r.plannedStart };
        if (actor.role === 'guardian') return base;
        const assigned = { ...base, crewId: r.crewId, vehicleId: r.vehicleId, registration: r.registration, locationSource: r.locationSource };
        return actor.role === 'dispatcher'
          ? { ...assigned, cancelReason: r.cancelReason, cancelReasonCode: r.cancelReasonCode, signalLost: r.signalLost }
          : assigned;
      });
    },

    // Crew the office can put on a trip: active crew members with the name the school gave them.
    async listCrew(actor: SchoolActor) {
      requireRole(actor, 'dispatcher');
      const { rows } = await pool.query<{ userId: string; name: string | null }>(
        `SELECT user_id AS "userId", display_name AS "name" FROM school_members
         WHERE school_id = $1 AND role = 'crew' AND revoked_at IS NULL
         ORDER BY display_name NULLS LAST, user_id LIMIT 1000`,
        [actor.schoolId],
      );
      return rows;
    },
    async listStudentsForSchool(actor: SchoolActor) {
      requireRole(actor, 'dispatcher');
      const { rows } = await pool.query<Student>(
        'SELECT id AS "studentId", roster_number AS "rosterNumber", name, class FROM students WHERE school_id = $1 ORDER BY roster_number COLLATE "C", id COLLATE "C" LIMIT 5001',
        [actor.schoolId],
      );
      return rows;
    },
    // The students a guardian is currently linked to in their school, for child
    // selection. A removed link drops the student; membership is already confirmed
    // by authenticate.
    async listStudentsForGuardian(actor: SchoolActor) {
      requireRole(actor, 'guardian');
      const { rows } = await pool.query<Student>(
        `SELECT s.id AS "studentId", s.roster_number AS "rosterNumber", s.name, s.class
         FROM guardian_links link
         JOIN students s ON (s.school_id, s.id) = (link.school_id, link.student_id)
         WHERE link.school_id = $1 AND link.guardian_id = $2
         ORDER BY s.id COLLATE "C"`,
        [actor.schoolId, actor.userId],
      );
      return rows;
    },

    async publish(actor: SchoolActor, tripId: string, crewId: string, studentIds: string[], serviceDate: string,
      source: { locationSource: LocationSource; vehicleId: string | null; routeId?: string | null; plannedStart?: string | null } = { locationSource: 'phone', vehicleId: null }) {
      requireRole(actor, 'dispatcher');
      const { locationSource, vehicleId } = source;
      const routeId = source.routeId ?? null;
      const plannedStart = source.plannedStart ?? null;
      return transaction(async client => {
        const dispatcher = await client.query(
          "SELECT 1 FROM school_members WHERE school_id = $1 AND user_id = $2 AND role = 'dispatcher' AND revoked_at IS NULL",
          [actor.schoolId, actor.userId],
        );
        if (dispatcher.rowCount !== 1) throw new TripProblem(403, 'Action not allowed');
        if (vehicleId !== null) {
          // A bus out of use cannot go on a new trip; a replay of an existing one still succeeds.
          const vehicle = await client.query('SELECT 1 FROM vehicles v WHERE school_id = $1 AND id = $2 AND (active OR EXISTS (SELECT 1 FROM trips t WHERE t.school_id = $1 AND t.id = $3))', [actor.schoolId, vehicleId, tripId]);
          if (vehicle.rowCount !== 1) throw new TripProblem(422, 'Vehicle is unavailable');
        }
        // A replay of an existing trip skips this check: it is compared on the conflict path, and
        // must still succeed after its route was archived.
        const exists = await client.query('SELECT 1 FROM trips WHERE school_id = $1 AND id = $2', [actor.schoolId, tripId]);
        if (routeId !== null && !exists.rowCount) {
          // FOR SHARE: a concurrent route delete waits, so the trip insert never hits a missing route.
          const route = await client.query('SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 AND archived_at IS NULL FOR SHARE', [actor.schoolId, routeId]);
          if (route.rowCount !== 1) throw new TripProblem(422, 'Route is unavailable');
        }
        const { rowCount } = await client.query(
          'INSERT INTO trips (school_id, id, crew_id, service_date, location_source, vehicle_id, route_id, planned_start, published_by) SELECT school_id, $2, user_id, $4, $5, $6, $7, $8::time, $9 FROM school_members WHERE school_id = $1 AND user_id = $3 AND role = \'crew\' AND revoked_at IS NULL ON CONFLICT (school_id, id) DO NOTHING',
          [actor.schoolId, tripId, crewId, serviceDate, locationSource, vehicleId, routeId, plannedStart, actor.userId],
        );
        if (rowCount !== 1) {
          const { rows } = await client.query<{ crew_id: string; service_date: string; status: Status; students: string[]; location_source: LocationSource; vehicle_id: string | null; route_id: string | null; planned_start: string | null }>(
            `SELECT crew_id, to_char(service_date, 'YYYY-MM-DD') AS service_date, status, location_source, vehicle_id, route_id,
                    to_char(planned_start, 'HH24:MI') AS planned_start,
                    ARRAY(SELECT student_id FROM trip_students WHERE school_id = $1 AND trip_id = $2) AS students
               FROM trips WHERE school_id = $1 AND id = $2`,
            [actor.schoolId, tripId],
          );
          const existing = rows[0];
          if (!existing) throw new TripProblem(422, 'Crew is unavailable');
          const matchingRoster = existing.students.length === studentIds.length &&
            studentIds.every(student => existing.students.includes(student));
          if (existing.crew_id !== crewId || existing.service_date !== serviceDate || !matchingRoster ||
            existing.location_source !== locationSource || existing.vehicle_id !== vehicleId || existing.route_id !== routeId ||
            existing.planned_start !== plannedStart) {
            throw new TripProblem(409, 'Conflicting trip publication');
          }
          return { tripId, status: existing.status, created: false };
        }
        const roster = await client.query(
          'INSERT INTO trip_students (school_id, trip_id, student_id) SELECT school_id, $2, id FROM students WHERE school_id = $1 AND id = ANY($3::text[])',
          [actor.schoolId, tripId, studentIds],
        );
        if (roster.rowCount !== studentIds.length) throw new TripProblem(422, 'Roster contains unavailable students');
        return { tripId, status: 'scheduled' as const, created: true };
      });
    },

    // Repeat (copy) every trip of an earlier day onto serviceDate: same route, crew, bus, source,
    // planned time and students. Cancelled trips are not copied. A copy is made once per source
    // trip and date (trips_repeated_from), so a second press or a second clerk changes nothing.
    // preview runs the same checks and rolls back, so the office can confirm before parents see it.
    async repeat(actor: SchoolActor, serviceDate: string, fromDate: string | null, preview = false) {
      requireRole(actor, 'dispatcher');
      const previewed = new Error('preview');
      let result: { fromDate: string | null; created: number; existing: number; skipped: { tripId: string; reason: string }[] } | undefined;
      try {
        await transaction(async client => {
          const dispatcher = await client.query<{ today: string }>(
            `SELECT to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS today FROM school_members
              WHERE school_id = $1 AND user_id = $2 AND role = 'dispatcher' AND revoked_at IS NULL`,
            [actor.schoolId, actor.userId]);
          if (dispatcher.rowCount !== 1) throw new TripProblem(403, 'Action not allowed');
          if (serviceDate < dispatcher.rows[0].today) throw new TripProblem(409, 'Copy onto today or a later day');
          if (fromDate !== null && fromDate >= serviceDate) throw new TripProblem(400, 'Choose an earlier day to copy');
          const from = fromDate ?? (await client.query<{ d: string | null }>(
            `SELECT to_char(max(service_date), 'YYYY-MM-DD') AS d FROM trips
              WHERE school_id = $1 AND service_date < $2::date AND status <> 'cancelled'`, [actor.schoolId, serviceDate])).rows[0].d;
          const existing = (await client.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM trips WHERE school_id = $1 AND service_date = $2::date AND status <> \'cancelled\'',
            [actor.schoolId, serviceDate])).rows[0].n;
          const skipped: { tripId: string; reason: string }[] = [];
          let created = 0;
          if (from !== null) {
            const { rows } = await client.query<{ id: string; route_id: string | null; crew_ok: boolean; bus_ok: boolean; device_ok: boolean }>(
              `SELECT t.id, t.route_id,
                      EXISTS (SELECT 1 FROM school_members m WHERE (m.school_id, m.user_id) = (t.school_id, t.crew_id)
                              AND m.role = 'crew' AND m.revoked_at IS NULL) AS crew_ok,
                      NOT EXISTS (SELECT 1 FROM vehicles v WHERE (v.school_id, v.id) = (t.school_id, t.vehicle_id) AND NOT v.active) AS bus_ok,
                      (t.location_source <> 'device' OR EXISTS (SELECT 1 FROM tracking_devices d
                              WHERE (d.school_id, d.vehicle_id) = (t.school_id, t.vehicle_id)
                              AND d.revoked_at IS NULL AND d.activated_at IS NOT NULL)) AS device_ok
                 FROM trips t WHERE t.school_id = $1 AND t.service_date = $2::date AND t.status <> 'cancelled'
                ORDER BY t.planned_start NULLS LAST, t.id`, [actor.schoolId, from]);
            for (const trip of rows) {
              if (!trip.crew_ok) { skipped.push({ tripId: trip.id, reason: 'crewUnavailable' }); continue; }
              if (!trip.bus_ok) { skipped.push({ tripId: trip.id, reason: 'busOutOfUse' }); continue; }
              if (!trip.device_ok) { skipped.push({ tripId: trip.id, reason: 'noActiveDevice' }); continue; }
              if (trip.route_id !== null) {
                // FOR SHARE, as in publish: a concurrent archive or delete waits for this copy.
                const route = await client.query('SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 AND archived_at IS NULL FOR SHARE',
                  [actor.schoolId, trip.route_id]);
                if (route.rowCount !== 1) { skipped.push({ tripId: trip.id, reason: 'routeArchived' }); continue; }
              }
              const id = randomUUID();
              const inserted = await client.query(
                `INSERT INTO trips (school_id, id, crew_id, service_date, location_source, vehicle_id, route_id, planned_start, repeated_from, published_by)
                 SELECT school_id, $3, crew_id, $4::date, location_source, vehicle_id, route_id, planned_start, id, $5
                   FROM trips WHERE school_id = $1 AND id = $2
                 ON CONFLICT DO NOTHING`, [actor.schoolId, trip.id, id, serviceDate, actor.userId]);
              if (inserted.rowCount !== 1) { skipped.push({ tripId: trip.id, reason: 'alreadyRepeated' }); continue; }
              await client.query(
                `INSERT INTO trip_students (school_id, trip_id, student_id)
                 SELECT school_id, $3, student_id FROM trip_students WHERE school_id = $1 AND trip_id = $2`,
                [actor.schoolId, trip.id, id]);
              created++;
            }
          }
          result = { fromDate: from, created, existing, skipped };
          if (preview) throw previewed;
        });
      } catch (error) {
        if (error !== previewed) throw error;
      }
      return result!;
    },

    async transition(actor: SchoolActor, tripId: string, command:
      { action: 'start' } | { action: 'end'; captureSession: string; finalSequence: number }) {
      const { action } = command;
      return transaction(async client => {
        const trip = await assignedTrip(client, actor, tripId);
        if (action === 'start') {
          if (trip.status === 'completed') throw new TripProblem(409, 'Trip already completed');
          // A cancelled trip is never started (ADR 0015); the crew app says so.
          if (trip.status === 'cancelled') throw new TripProblem(409, 'Trip was cancelled');
          const captureSession = trip.capture_session ?? randomUUID();
          if (trip.status === 'scheduled') {
            if (trip.vehicle_id) await requireAvailableBus(client, actor.schoolId, tripId, trip.vehicle_id);
            await client.query(
              "UPDATE trips SET status = 'active', started_at = now(), capture_session = $3 WHERE school_id = $1 AND id = $2",
              [actor.schoolId, tripId, captureSession],
            );
            await enqueue(client, actor.schoolId, tripId, 'trip_started');
          }
          return { status: 'active', captureSession };
        }
        if (trip.status === 'cancelled') throw new TripProblem(409, 'Trip was cancelled');
        if (trip.status === 'scheduled') throw new TripProblem(409, 'Trip has not started');
        if (trip.capture_session !== command.captureSession) throw new TripProblem(409, 'Capture session mismatch');
        if (trip.status === 'completed') {
          // The office ended it while this phone was away; the phone's own count no longer matters.
          if (trip.ended_by !== null) return { status: 'completed' };
          if (Number(trip.final_sequence) !== command.finalSequence) throw new TripProblem(409, 'Conflicting trip completion');
          return { status: 'completed' };
        }

        const { rows: [progress] } = await client.query<{ count: string; latest: string }>(
          'SELECT count(*) AS count, coalesce(max(sequence), 0) AS latest FROM location_fixes WHERE school_id = $1 AND trip_id = $2',
          [actor.schoolId, tripId],
        );
        if (Number(progress.count) !== command.finalSequence || Number(progress.latest) !== command.finalSequence) {
          throw new TripProblem(409, 'Final location sequence does not match committed fixes');
        }
        await client.query(
          "UPDATE trips SET status = 'completed', ended_at = now(), final_sequence = $3 WHERE school_id = $1 AND id = $2",
          [actor.schoolId, tripId, command.finalSequence],
        );
        await enqueue(client, actor.schoolId, tripId, 'trip_ended');
        return { status: 'completed' };
      });
    },

    async recordFix(actor: SchoolActor, tripId: string, session: string, fix: Fix) {
      return transaction(async client => {
        const trip = await assignedTrip(client, actor, tripId);
        if (trip.capture_session !== session) throw new TripProblem(409, 'Capture session mismatch');
        const params = [actor.schoolId, tripId, fix.sequence];
        const { rows } = await client.query<FixRow>(
          'SELECT sequence, latitude, longitude, captured_at FROM location_fixes WHERE school_id = $1 AND trip_id = $2 AND sequence = $3',
          params,
        );
        if (rows[0]) {
          if (!sameFix(toFix(rows[0]), fix)) throw new TripProblem(409, 'Conflicting location retry');
          return { outcome: 'duplicate' };
        }
        if (trip.status !== 'active') throw new TripProblem(409, 'Trip is not active');
        // Only a new fix costs budget; a resend of a stored fix (lost ACK) is answered for free.
        if (!await takeIngestSlot(client, actor.schoolId, 'trip', tripId.toLowerCase())) {
          throw new TripProblem(429, 'Too many requests');
        }
        await client.query(
          'INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at) VALUES ($1, $2, $3, $4, $5, $6)',
          [...params, fix.latitude, fix.longitude, fix.capturedAt],
        );
        // Under the row lock, so the silent-phone check in evaluator.ts sees this fix. Only a recently
        // captured fix clears the flag; an old backlog replayed late does not mean the phone is back.
        await client.query(
          `UPDATE trips SET last_fix_at = now(),
             signal_lost_at = CASE WHEN $3::bigint >= (extract(epoch FROM now()) * 1000)::bigint - $4 THEN NULL ELSE signal_lost_at END
           WHERE school_id = $1 AND id = $2`,
          [actor.schoolId, tripId, fix.capturedAt, RECOVERED_CAPTURE_AGE_MS]);
        return { outcome: 'recorded' };
      });
    },

    async guardianSnapshot(actor: SchoolActor, tripId: string, studentId: string) {
      requireRole(actor, 'guardian');
      // The trip's declared location_source picks exactly one store, so a phone and a
      // device never compete silently for the bus position.
      const { rows } = await pool.query<{ status: Status; sequence: string | null; age_ms: string | null; source: LocationSource | null;
        stop_id: string | null; stop_name: string | null; stop_eta: { etaSeconds: number; basis: 'route' | 'direct' } | null; eval_age_ms: string | null;
        mark_kind: string | null; mark_at: string | null; delay_minutes: number | null; delay_reported_at: Date | null; cancel_reason_code: string | null } & Omit<FixRow, 'sequence'>>(
        `SELECT t.status, t.delay_minutes, t.delay_reported_at, t.cancel_reason_code, latest.sequence, latest.latitude, latest.longitude, latest.captured_at, latest.age_ms, latest.source,
                rs.id AS stop_id, rs.name AS stop_name, tp.etas -> rs.id AS stop_eta,
                (extract(epoch FROM (now() - tp.evaluated_at)) * 1000)::bigint AS eval_age_ms,
                mark.kind AS mark_kind, mark.recorded_at AS mark_at
         FROM trips t
         JOIN trip_students roster ON (roster.school_id, roster.trip_id) = (t.school_id, t.id)
         JOIN guardian_links link ON (link.school_id, link.student_id) = (roster.school_id, roster.student_id)
         JOIN school_members member ON (member.school_id, member.user_id, member.role) =
           (link.school_id, link.guardian_id, link.guardian_role) AND member.revoked_at IS NULL
         LEFT JOIN LATERAL (
           (SELECT sequence, latitude, longitude, captured_at, 'phone'::text AS source,
                   ${PHONE_AGE_MS} AS age_ms
            FROM location_fixes
            WHERE t.location_source = 'phone' AND school_id = t.school_id AND trip_id = t.id AND t.status = 'active'
            ORDER BY sequence DESC LIMIT 1)
           UNION ALL
           -- Device clocks are GPS-disciplined, so age is the older of receive age and
           -- capture age: a late-uploaded buffered reading is never shown as fresh.
           (SELECT NULL::bigint, latitude, longitude, captured_at, 'device',
                   greatest(0, (extract(epoch FROM (now() - received_at)) * 1000)::bigint,
                            (extract(epoch FROM now()) * 1000)::bigint - captured_at)
            FROM vehicle_positions
            WHERE t.location_source = 'device' AND school_id = t.school_id AND vehicle_id = t.vehicle_id AND t.status = 'active'
              AND captured_at <= (extract(epoch FROM now()) * 1000)::bigint + 60000
              AND device_id IN (SELECT id FROM tracking_devices WHERE revoked_at IS NULL)
            ORDER BY captured_at DESC LIMIT 1)
         ) latest ON true
         -- The child's stop on this trip's route, and the evaluator's latest ETA for it.
         LEFT JOIN student_stops ss ON ss.school_id = t.school_id AND ss.route_id = t.route_id AND ss.student_id = roster.student_id
         LEFT JOIN route_stops rs ON rs.school_id = ss.school_id AND rs.route_id = ss.route_id AND rs.id = stop_on(ss.school_id, ss.route_id, ss.stop_id, t.service_date)
         LEFT JOIN trip_progress tp ON tp.school_id = t.school_id AND tp.trip_id = t.id
         -- The child's latest boarding mark on this trip (ADR 0012).
         LEFT JOIN LATERAL (
           SELECT kind, recorded_at FROM attendance_events a
           WHERE a.school_id = t.school_id AND a.trip_id = t.id AND a.student_id = roster.student_id
           ORDER BY recorded_at DESC, id DESC LIMIT 1
         ) mark ON true
         WHERE t.school_id = $1 AND t.id = $2 AND roster.student_id = $3 AND link.guardian_id = $4`,
        [actor.schoolId, tripId, studentId, actor.userId],
      );
      const row = rows[0];
      if (!row) throw new TripProblem(404, 'Trip not found');
      const ageMs = row.age_ms === null ? null : Number(row.age_ms);
      // receiveAgeMs is the time since the server last heard from the bus, or since the capture when
      // what it heard was an old position (PHONE_AGE_MS).
      // Location age, if shown on a map, is the client's own captured_at delta.
      const latest = row.source === null ? null : {
        ...(row.sequence === null ? {} : { sequence: Number(row.sequence) }),
        latitude: row.latitude, longitude: row.longitude, capturedAt: Number(row.captured_at),
        receiveAgeMs: ageMs as number, source: row.source,
      };
      const freshness = freshnessOf(row.status, ageMs);
      const stop = row.stop_id === null ? null : { id: row.stop_id, name: row.stop_name as string };
      // A live ETA needs a fresh position and a recent evaluation. With a stale position the last
      // estimate is kept (ADR 0017) and the apps label it with the position's age. A reached stop
      // has no entry, so its ETA disappears.
      const evalAge = row.eval_age_ms === null ? null : Number(row.eval_age_ms);
      const eta = stop && row.stop_eta && (freshness === 'stale' || (freshness === 'fresh' && evalAge !== null && evalAge <= STALE_AFTER_MS))
        ? { etaSeconds: row.stop_eta.etaSeconds, basis: row.stop_eta.basis }
        : null;
      const attendance = row.mark_kind === null || row.mark_kind === 'cleared' ? null
        : { state: row.mark_kind as 'boarded' | 'dropped' | 'absent', at: Number(row.mark_at) };
      // A reported delay (ADR 0015) while the trip is still to run or running. The free-text note
      // stays with the school.
      const delay = row.delay_minutes !== null && row.delay_reported_at && (row.status === 'scheduled' || row.status === 'active')
        ? { minutes: row.delay_minutes, reportedAt: row.delay_reported_at.toISOString() }
        : null;
      // The reason picked from the fixed list, never the school's free text.
      const cancelReason = row.status === 'cancelled' ? row.cancel_reason_code : null;
      return { status: row.status, freshness, latest, stop, eta, attendance, delay, cancelReason };
    },
  };
}

export type TripStore = ReturnType<typeof postgresTrips>;
