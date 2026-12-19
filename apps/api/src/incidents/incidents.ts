// Panic incidents for the school's dispatchers (ADR 0011). The gateway opens them from live panic
// presses (devices/ingest.ts); here a dispatcher sees them, acknowledges and resolves them. The
// crew decides whether to escalate (to the transport in-charge or 112): there is no automatic
// escalation timer (ADR 0011, approval). Parents are never told from here. The crew of the trip
// sees its open incidents (smaller shape, read only) once a dispatcher has acknowledged them: a
// child may press because of the crew, so an adult at the school sees it first (HoE, option b).
import type { Pool } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { isUuid } from '../trips/validation.ts';

export type Resolution = 'genuine' | 'accidental' | 'test';
export type Incident = {
  // registration: the bus, or the route's name when the trip has no bus. fromCrew: SOS in the crew app.
  id: string; vehicleId: string | null; registration: string; fromCrew: boolean; tripId: string | null; crewId: string | null;
  openedAt: string; lastPressAt: string; presses: number; latitude: number | null; longitude: number | null; lastLatitude: number | null; lastLongitude: number | null;
  acknowledgedAt: string | null; acknowledgedBy: string | null;
  resolvedAt: string | null; resolvedBy: string | null; resolution: Resolution | null; note: string | null;
};
// What a crew member sees: the open incidents on their own running trips.
export type CrewIncident = { id: string; registration: string; tripId: string; openedAt: string; lastPressAt: string; presses: number; acknowledgedAt: string | null };
// A panic the unit sent late (it was offline when pressed): shown, never raised as live.
export type DelayedPanic = { vehicleId: string; registration: string; capturedAt: number | null; receivedAt: string };

const RESOLUTIONS = new Set<Resolution>(['genuine', 'accidental', 'test']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const INCIDENTS_PATH = /^\/v1\/incidents(?:\/([^/]+)\/(acknowledge|resolve))?$/;

const SELECT = `
  SELECT i.id, i.vehicle_id AS "vehicleId", coalesce(v.registration, r.name, 'bus') AS registration, i.device_id IS NULL AS "fromCrew", i.trip_id AS "tripId", t.crew_id AS "crewId",
         i.opened_at AS "openedAt", i.last_press_at AS "lastPressAt", i.presses, i.latitude, i.longitude,
         i.last_latitude AS "lastLatitude", i.last_longitude AS "lastLongitude",
         i.acknowledged_at AS "acknowledgedAt", i.acknowledged_by AS "acknowledgedBy",
         i.resolved_at AS "resolvedAt", i.resolved_by AS "resolvedBy", i.resolution, i.note
  FROM panic_incidents i
  LEFT JOIN vehicles v ON v.school_id = i.school_id AND v.id = i.vehicle_id
  LEFT JOIN trips t ON t.school_id = i.school_id AND t.id = i.trip_id
  LEFT JOIN routes r ON r.school_id = t.school_id AND r.id = t.route_id`;

function requireDispatcher(actor: SchoolActor) {
  if (actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
}

export function incidentStore(pool: Pool) {
  const one = async (schoolId: string, id: string) =>
    (await pool.query<Incident>(`${SELECT} WHERE i.school_id = $1 AND i.id = $2`, [schoolId, id])).rows[0];
  return {
    // Every open incident, however old, and those resolved in the last 24 hours.
    async list(actor: SchoolActor): Promise<{ incidents: Incident[]; delayed: DelayedPanic[] }> {
      requireDispatcher(actor);
      const [incidents, delayed] = await Promise.all([
        pool.query<Incident>(
          `${SELECT}
           WHERE i.school_id = $1 AND (i.resolved_at IS NULL OR i.resolved_at > now() - interval '24 hours')
           ORDER BY (i.resolved_at IS NULL) DESC, i.opened_at DESC
           LIMIT 50`, [actor.schoolId]),
        pool.query<DelayedPanic>(
          `SELECT e.vehicle_id AS "vehicleId", v.registration, e.captured_at AS "capturedAt", e.received_at AS "receivedAt"
           FROM device_events e JOIN vehicles v ON v.school_id = e.school_id AND v.id = e.vehicle_id
           WHERE e.school_id = $1 AND e.kind = 'emergency' AND NOT e.live AND e.received_at > now() - interval '24 hours'
           ORDER BY e.received_at DESC LIMIT 20`, [actor.schoolId]),
      ]);
      return {
        incidents: incidents.rows,
        delayed: delayed.rows.map(d => ({ ...d, capturedAt: d.capturedAt === null ? null : Number(d.capturedAt) })),
      };
    },

    async listForCrew(actor: SchoolActor): Promise<CrewIncident[]> {
      if (actor.role !== 'crew') throw new TripProblem(403, 'Action not allowed');
      const { rows } = await pool.query<CrewIncident>(
        `SELECT i.id, coalesce(v.registration, r.name, 'bus') AS registration, i.trip_id AS "tripId", i.opened_at AS "openedAt", i.last_press_at AS "lastPressAt",
                i.presses, i.acknowledged_at AS "acknowledgedAt"
         FROM panic_incidents i
         JOIN trips t ON t.school_id = i.school_id AND t.id = i.trip_id
         LEFT JOIN vehicles v ON v.school_id = i.school_id AND v.id = i.vehicle_id
         LEFT JOIN routes r ON r.school_id = t.school_id AND r.id = t.route_id
         WHERE i.school_id = $1 AND t.crew_id = $2 AND t.status = 'active' AND i.resolved_at IS NULL
           AND i.acknowledged_at IS NOT NULL
         ORDER BY i.opened_at DESC LIMIT 5`, [actor.schoolId, actor.userId]);
      return rows;
    },

    // The crew presses SOS on their running trip. Like a panic button press: it joins the trip's open
    // incident if that was pressed in the last 10 minutes, else opens one. Never rate limited.
    async raise(actor: SchoolActor, tripId: string, at: { latitude: number; longitude: number } | null): Promise<{ id: string; presses: number }> {
      if (actor.role !== 'crew') throw new TripProblem(403, 'Action not allowed');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: [trip] } = await client.query<{ vehicle_id: string | null }>(
          "SELECT vehicle_id FROM trips WHERE school_id = $1 AND id = $2 AND crew_id = $3 AND status = 'active'", [actor.schoolId, tripId, actor.userId]);
        if (!trip) throw new TripProblem(409, 'Trip is not active');
        // The same lock as a button press on this bus (devices/ingest.ts), so the two join one incident.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['panic:' + actor.schoolId + ':' + (trip.vehicle_id ?? tripId)]);
        const joined = await client.query<{ id: string; presses: number }>(
          `UPDATE panic_incidents SET presses = presses + 1, last_press_at = now(),
             last_latitude = coalesce($3, last_latitude), last_longitude = coalesce($4, last_longitude)
           WHERE school_id = $1 AND trip_id = $2 AND resolved_at IS NULL AND last_press_at > now() - interval '10 minutes' RETURNING id, presses`,
          [actor.schoolId, tripId, at?.latitude ?? null, at?.longitude ?? null]);
        const { rows: [incident] } = joined.rowCount ? joined : await client.query<{ id: string; presses: number }>(
          `INSERT INTO panic_incidents (school_id, id, vehicle_id, trip_id, latitude, longitude, last_latitude, last_longitude)
           VALUES ($1, gen_random_uuid(), $2, $3, $4, $5, $4, $5) RETURNING id, presses`,
          [actor.schoolId, trip.vehicle_id, tripId, at?.latitude ?? null, at?.longitude ?? null]);
        await client.query('COMMIT');
        return incident;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },

    // Idempotent: a second acknowledgement keeps the first person and time.
    async acknowledge(actor: SchoolActor, id: string): Promise<Incident | undefined> {
      requireDispatcher(actor);
      await pool.query(
        `UPDATE panic_incidents SET acknowledged_at = now(), acknowledged_by = $3
         WHERE school_id = $1 AND id = $2 AND acknowledged_at IS NULL`, [actor.schoolId, id, actor.userId]);
      return one(actor.schoolId, id);
    },

    // Resolving acknowledges too, if nobody had. Once resolved, an incident is not reopened or
    // rewritten; a new press after that opens a new incident.
    async resolve(actor: SchoolActor, id: string, resolution: Resolution, note: string | null): Promise<Incident | undefined> {
      requireDispatcher(actor);
      const { rowCount } = await pool.query(
        `UPDATE panic_incidents SET resolved_at = now(), resolved_by = $3, resolution = $4, note = $5,
           acknowledged_at = coalesce(acknowledged_at, now()), acknowledged_by = coalesce(acknowledged_by, $3)
         WHERE school_id = $1 AND id = $2 AND resolved_at IS NULL`, [actor.schoolId, id, actor.userId, resolution, note]);
      const incident = await one(actor.schoolId, id);
      if (incident && !rowCount) throw new TripProblem(409, 'This incident is already resolved');
      return incident;
    },
  };
}
export type IncidentStore = ReturnType<typeof incidentStore>;

export function incidentHttp(store: IncidentStore, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      const m = new URL(request.url).pathname.match(INCIDENTS_PATH);
      if (!m) return respond(404, { error: 'Not found' });
      // The crew may only read their own trips' open incidents.
      if (actor.role === 'crew' && !m[1] && request.method === 'GET') return respond(200, { incidents: await store.listForCrew(actor) });
      if (actor.role === 'crew' && !m[1] && request.method === 'POST') {
        const { tripId, latitude, longitude } = await readBody(request);
        if (!isUuid(tripId)) throw new TripProblem(400, 'Invalid trip');
        // A bad position never stops an SOS; it is sent without one.
        const ok = (v: unknown, max: number): v is number => typeof v === 'number' && Math.abs(v) <= max;
        return respond(201, { incident: await store.raise(actor, tripId, ok(latitude, 90) && ok(longitude, 180) ? { latitude, longitude } : null) });
      }
      if (actor.role !== 'dispatcher') return respond(403, { error: 'Action not allowed' });
      if (!m[1]) {
        if (request.method !== 'GET') return respond(405, { error: 'Method not allowed' });
        return respond(200, await store.list(actor));
      }
      if (!UUID.test(m[1])) return respond(404, { error: 'Not found' });
      if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
      let incident: Incident | undefined;
      if (m[2] === 'acknowledge') incident = await store.acknowledge(actor, m[1]);
      else {
        const { resolution, note } = await readBody(request);
        if (typeof resolution !== 'string' || !RESOLUTIONS.has(resolution as Resolution)) {
          throw new TripProblem(400, 'Resolution must be genuine, accidental or test');
        }
        if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > 500)) {
          throw new TripProblem(400, 'Note must be text of at most 500 characters');
        }
        incident = await store.resolve(actor, m[1], resolution as Resolution, typeof note === 'string' && note.trim() ? note.trim() : null);
      }
      return incident ? respond(200, { incident }) : respond(404, { error: 'Not found' });
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
