// Trip exceptions (#67, #120, ADR 0015). A dispatcher cancels a scheduled trip, swaps its bus or
// crew before it starts or replaces the bus during phone tracking, ends a running trip (for example
// the crew phone died), and the dispatcher or the trip's crew reports a delay. Each change locks
// the trip row, writes an append-only audit row and queues a guardian push in the same
// transaction. Absence stays a manual crew mark (ADR 0012); nothing here, and nothing driven by
// GPS, marks a child absent.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from './trip.ts';
import { TripProblem, requireAvailableBus, type LocationSource } from './postgres.ts';
import { readBody, respond } from './http.ts';
import { isId, isUuid } from './validation.ts';

export const EXCEPTIONS_PATH = /^\/v1\/trips\/([^/]+)\/(cancel|delay|reassign|office-end)$/;
export const DELAY_MIN = 5;
export const DELAY_MAX = 120;
export const DELAY_NOTE_MAX = 140;
export const CANCEL_REASON_MAX = 200;
// Parents see only a reason picked from this list (ADR 0017); the free text stays with the school.
export const CANCEL_REASON_CODES = ['weather', 'breakdown', 'school_closed', 'other'] as const;
export type CancelReasonCode = typeof CANCEL_REASON_CODES[number];
// At most one delay push per trip in this window; a newer report replaces a held one.
export const EXCEPTION_PUSH_GAP_MS = 10 * 60_000;

type Status = 'scheduled' | 'active' | 'completed' | 'cancelled';
type Locked = {
  today: boolean; status: Status; crew_id: string; vehicle_id: string | null; location_source: LocationSource;
  delay_minutes: number | null; delay_note: string | null; delay_reported_at: Date | null;
  cancel_reason: string | null; cancel_reason_code: CancelReasonCode | null; cancelled_at: Date | null;
  end_reason: string | null; ended_at: Date | null; final_sequence: string | null;
};
export type Delay = { minutes: number; note: string | null; reportedAt: string };
export type Assignment = { crewId: string; vehicleId: string | null; locationSource: LocationSource };
export type Reassign = { crewId?: string; vehicleId?: string | null; locationSource?: LocationSource };

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function tripExceptions(pool: Pool) {
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const value = await work(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // The trip, locked, as this actor may act on it: any trip of a dispatcher's school, or the
  // crew member's own trip. Anything else is not found (no hint that it exists).
  async function lockTrip(client: PoolClient, actor: SchoolActor, tripId: string): Promise<Locked> {
    const { rows } = await client.query<Locked>(
      `SELECT t.status, t.crew_id, t.vehicle_id, t.location_source, t.delay_minutes, t.delay_note, t.delay_reported_at,
              t.cancel_reason, t.cancel_reason_code, t.cancelled_at, t.end_reason, t.ended_at, t.final_sequence, t.service_date = (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date AS today
       FROM trips t
       JOIN school_members m ON m.school_id = t.school_id AND m.user_id = $3 AND m.role = $4 AND m.revoked_at IS NULL
       WHERE t.school_id = $1 AND t.id = $2 AND ($4 = 'dispatcher' OR ($4 = 'crew' AND t.crew_id = $3))
       FOR UPDATE OF t`,
      [actor.schoolId, tripId, actor.userId, actor.role]);
    if (!rows[0]) throw new TripProblem(404, 'Trip not found');
    return rows[0];
  }

  async function audit(client: PoolClient, actor: SchoolActor, tripId: string, kind: 'cancelled' | 'delayed' | 'reassigned' | 'ended',
    before: unknown, after: unknown) {
    await client.query(
      `INSERT INTO trip_exception_events (school_id, trip_id, kind, actor_id, actor_role, before, after)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [actor.schoolId, tripId, kind, actor.userId, actor.role, JSON.stringify(before), JSON.stringify(after)]);
  }

  async function queueLatest(client: PoolClient, schoolId: string, tripId: string, kind: 'trip_changed' | 'trip_delayed',
    payload: Record<string, unknown>) {
    const held = await client.query<{ id: string; payload: Record<string, unknown> }>(
      `SELECT id, payload FROM notification_outbox
       WHERE school_id = $1 AND trip_id = $2 AND kind = $3 AND fanned_out_at IS NULL
       ORDER BY id DESC LIMIT 1 FOR UPDATE`, [schoolId, tripId, kind]);
    if (held.rows[0]) {
      const previous = held.rows[0].payload;
      const merged = kind === 'trip_changed'
        ? { ...previous, ...payload, crewChanged: previous.crewChanged === true || payload.crewChanged === true }
        : payload;
      await client.query('UPDATE notification_outbox SET payload = $2 WHERE id = $1', [held.rows[0].id, merged]);
      return;
    }
    await client.query(
      `INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key, payload, not_before)
       SELECT $1::text, $2::uuid, $3::text, $4, $5, (SELECT max(fanned_out_at) + make_interval(secs => $6)
          FROM notification_outbox WHERE school_id = $1 AND trip_id = $2 AND kind = $3
          HAVING max(fanned_out_at) + make_interval(secs => $6) > now())`,
      [schoolId, tripId, kind, `${kind}:${tripId}:${randomUUID()}`, payload, EXCEPTION_PUSH_GAP_MS / 1000]);
  }

  function requireDispatcher(actor: SchoolActor) {
    if (actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
  }

  return {
    // Only a scheduled trip is cancelled. Cancelling again returns the same result and changes
    // nothing; a running or finished trip is refused.
    async cancel(actor: SchoolActor, tripId: string, reason: string, reasonCode: CancelReasonCode | null = null) {
      requireDispatcher(actor);
      return transaction(async client => {
        const trip = await lockTrip(client, actor, tripId);
        if (trip.status === 'cancelled') {
          return { tripId, status: 'cancelled' as const, reason: trip.cancel_reason, reasonCode: trip.cancel_reason_code, cancelledAt: iso(trip.cancelled_at) };
        }
        if (trip.status === 'active') throw new TripProblem(409, 'Trip has started and cannot be cancelled. End it from the crew app.');
        if (trip.status === 'completed') throw new TripProblem(409, 'Trip already completed');
        const { rows: [row] } = await client.query<{ cancelled_at: Date }>(
          `UPDATE trips SET status = 'cancelled', cancelled_at = now(), cancelled_by = $3, cancel_reason = $4, cancel_reason_code = $5
           WHERE school_id = $1 AND id = $2 RETURNING cancelled_at`,
          [actor.schoolId, tripId, actor.userId, reason, reasonCode]);
        await audit(client, actor, tripId, 'cancelled', { status: trip.status },
          { status: 'cancelled', reason, ...(reasonCode ? { reasonCode } : {}) });
        await client.query(
          `INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key, payload) VALUES ($1, $2, 'trip_cancelled', $3, $4)
           ON CONFLICT (school_id, dedupe_key) DO NOTHING`,
          [actor.schoolId, tripId, `trip_cancelled:${tripId}`, reasonCode ? { reasonCode } : {}]);
        return { tripId, status: 'cancelled' as const, reason, reasonCode, cancelledAt: iso(row.cancelled_at) };
      });
    },

    // The office ends a running trip, for example when the crew phone died. It completes with the
    // fixes already committed as its final sequence; a later end from the crew phone is accepted
    // as is (transition in postgres.ts). Ending again returns the first result.
    async officeEnd(actor: SchoolActor, tripId: string, reason: string) {
      requireDispatcher(actor);
      return transaction(async client => {
        const trip = await lockTrip(client, actor, tripId);
        if (trip.status === 'completed' && trip.end_reason !== null) {
          return { tripId, status: 'completed' as const, reason: trip.end_reason, endedAt: iso(trip.ended_at), finalSequence: Number(trip.final_sequence) };
        }
        if (trip.status === 'completed') throw new TripProblem(409, 'Trip already completed');
        if (trip.status === 'cancelled') throw new TripProblem(409, 'Trip was cancelled');
        if (trip.status === 'scheduled') throw new TripProblem(409, 'Trip has not started. Cancel it instead.');
        const { rows: [row] } = await client.query<{ ended_at: Date; final_sequence: string }>(
          `UPDATE trips SET status = 'completed', ended_at = now(), ended_by = $3, end_reason = $4, signal_lost_at = NULL,
             final_sequence = (SELECT coalesce(max(sequence), 0) FROM location_fixes WHERE school_id = $1 AND trip_id = $2)
           WHERE school_id = $1 AND id = $2 RETURNING ended_at, final_sequence`,
          [actor.schoolId, tripId, actor.userId, reason]);
        const finalSequence = Number(row.final_sequence);
        await audit(client, actor, tripId, 'ended', { status: 'active' }, { status: 'completed', reason, finalSequence });
        // Same key as a crew end, so parents hear "trip completed" once whoever ends it.
        await client.query(
          `INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key) VALUES ($1, $2, 'trip_ended', $3)
           ON CONFLICT (school_id, dedupe_key) DO NOTHING`,
          [actor.schoolId, tripId, `trip_ended:${tripId}`]);
        return { tripId, status: 'completed' as const, reason, endedAt: iso(row.ended_at), finalSequence };
      });
    },

    // A clear or delay replaces the previous report and its pending notification.
    async delay(actor: SchoolActor, tripId: string, minutes: number, note: string | null) {
      if (actor.role !== 'dispatcher' && actor.role !== 'crew') throw new TripProblem(403, 'Action not allowed');
      return transaction(async client => {
        const trip = await lockTrip(client, actor, tripId);
        if (trip.status === 'cancelled') throw new TripProblem(409, 'Trip was cancelled');
        if (trip.status === 'completed') throw new TripProblem(409, 'Trip already completed');
        if (!trip.today) throw new TripProblem(409, "Delay can only be reported on today's trips");
        if (minutes === 0 && trip.delay_minutes === null) return { tripId, status: trip.status, delay: null };
        const { rows: [row] } = await client.query<{ delay_reported_at: Date | null }>(
          `UPDATE trips SET delay_minutes = $3, delay_note = $4, delay_reported_at = CASE WHEN $3::integer IS NULL THEN NULL ELSE now() END, delay_reported_by = $5
           WHERE school_id = $1 AND id = $2 RETURNING delay_reported_at`,
          [actor.schoolId, tripId, minutes || null, minutes ? note : null, minutes ? actor.userId : null]);
        await audit(client, actor, tripId, 'delayed',
          { minutes: trip.delay_minutes, note: trip.delay_note, reportedAt: iso(trip.delay_reported_at) },
          { minutes: minutes || null, note: minutes ? note : null, reportedAt: iso(row.delay_reported_at) });

        await queueLatest(client, actor.schoolId, tripId, 'trip_delayed', { minutes });
        return { tripId, status: trip.status, delay: row.delay_reported_at ? { minutes, note, reportedAt: row.delay_reported_at.toISOString() } : null };
      });
    },

    // A running phone trip keeps its existing crew and capture session during a bus swap.
    async reassign(actor: SchoolActor, tripId: string, change: Reassign) {
      requireDispatcher(actor);
      return transaction(async client => {
        const trip = await lockTrip(client, actor, tripId);
        if (trip.status === 'completed') throw new TripProblem(409, 'Trip already completed');
        if (trip.status === 'cancelled') throw new TripProblem(409, 'Trip was cancelled');
        const before: Assignment = { crewId: trip.crew_id, vehicleId: trip.vehicle_id, locationSource: trip.location_source };
        const after: Assignment = {
          crewId: change.crewId ?? before.crewId,
          vehicleId: change.vehicleId === undefined ? before.vehicleId : change.vehicleId,
          locationSource: change.locationSource ?? before.locationSource,
        };
        if (trip.status === 'active' && (before.locationSource !== 'phone' || after.locationSource !== 'phone' ||
            after.crewId !== before.crewId || !after.vehicleId)) {
          throw new TripProblem(409, 'A running trip can only change its bus while the same crew phone keeps tracking');
        }
        if (after.locationSource === 'device' && after.vehicleId === null) throw new TripProblem(400, 'A bus GPS unit trip needs a bus');
        if (after.crewId !== before.crewId) {
          const crew = await client.query(
            "SELECT 1 FROM school_members WHERE school_id = $1 AND user_id = $2 AND role = 'crew' AND revoked_at IS NULL",
            [actor.schoolId, after.crewId]);
          if (crew.rowCount !== 1) throw new TripProblem(422, 'Crew is unavailable');
        }
        let registration: string | null = null;
        if (after.vehicleId !== null) {
          // Only a running trip moving to another bus must find it free; a scheduled trip is checked at start.
          if (trip.status === 'active' && after.vehicleId !== before.vehicleId) await requireAvailableBus(client, actor.schoolId, tripId, after.vehicleId);
          const vehicle = await client.query<{ registration: string; tracked: boolean }>(
            `SELECT v.registration, EXISTS (SELECT 1 FROM tracking_devices d WHERE d.school_id = v.school_id AND d.vehicle_id = v.id
               AND d.revoked_at IS NULL AND d.activated_at IS NOT NULL) AS tracked
             FROM vehicles v WHERE v.school_id = $1 AND v.id = $2 AND (v.active OR v.id = $3)`, [actor.schoolId, after.vehicleId, before.vehicleId]);
          if (!vehicle.rows[0]) throw new TripProblem(422, 'Vehicle is unavailable');
          if (after.locationSource === 'device' && !vehicle.rows[0].tracked) throw new TripProblem(422, 'Vehicle has no active GPS unit');
          registration = vehicle.rows[0].registration;
        }
        const crewChanged = after.crewId !== before.crewId;
        const busChanged = after.vehicleId !== before.vehicleId;
        if (!crewChanged && !busChanged && after.locationSource === before.locationSource) {
          return { tripId, status: trip.status, ...after, registration, changed: false };
        }
        await client.query(
          'UPDATE trips SET crew_id = $3, vehicle_id = $4, location_source = $5 WHERE school_id = $1 AND id = $2',
          [actor.schoolId, tripId, after.crewId, after.vehicleId, after.locationSource]);
        await audit(client, actor, tripId, 'reassigned', before, { ...after, registration });
        // Guardians hear about a new bus (by registration) or new crew; a source switch alone is internal.
        if (crewChanged || busChanged) {
          await queueLatest(client, actor.schoolId, tripId, 'trip_changed',
            { crewChanged, ...(busChanged ? { registration } : {}) });
        }
        return { tripId, status: trip.status, ...after, registration, changed: true };
      });
    },
  };
}
export type TripExceptions = ReturnType<typeof tripExceptions>;

export function tripExceptionHttp(store: TripExceptions, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      const m = new URL(request.url).pathname.match(EXCEPTIONS_PATH);
      const tripId = m ? decodeURIComponent(m[1]).toLowerCase() : '';
      if (!m || !isUuid(tripId)) return respond(404, { error: 'Not found' });
      if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
      const action = m[2];
      if (action === 'delay') {
        if (actor.role !== 'dispatcher' && actor.role !== 'crew') return respond(403, { error: 'Action not allowed' });
        const { minutes, note } = await readBody(request);
        if (typeof minutes !== 'number' || !Number.isInteger(minutes) || (minutes !== 0 && minutes < DELAY_MIN) || minutes > DELAY_MAX) {
          throw new TripProblem(400, `Use zero to clear the delay or a whole number from ${DELAY_MIN} to ${DELAY_MAX}`);
        }
        if (note !== undefined && note !== null && (typeof note !== 'string' || note.trim().length > DELAY_NOTE_MAX)) {
          throw new TripProblem(400, `Note must be text of at most ${DELAY_NOTE_MAX} characters`);
        }
        return respond(200, await store.delay(actor, tripId, minutes, typeof note === 'string' && note.trim() ? note.trim() : null));
      }
      if (actor.role !== 'dispatcher') return respond(403, { error: 'Action not allowed' });
      const body = await readBody(request);
      if (action === 'cancel' || action === 'office-end') {
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (!reason || reason.length > CANCEL_REASON_MAX) throw new TripProblem(400, `Reason is required, at most ${CANCEL_REASON_MAX} characters`);
        if (action === 'office-end') return respond(200, await store.officeEnd(actor, tripId, reason));
        const code = body.reasonCode ?? null;
        if (code !== null && !CANCEL_REASON_CODES.includes(code as CancelReasonCode)) {
          throw new TripProblem(400, `reasonCode must be one of ${CANCEL_REASON_CODES.join(', ')}`);
        }
        return respond(200, await store.cancel(actor, tripId, reason, code as CancelReasonCode | null));
      }
      const { crewId, vehicleId, locationSource } = body;
      if ((crewId !== undefined && !isId(crewId)) || (vehicleId !== undefined && vehicleId !== null && !isId(vehicleId)) ||
        (locationSource !== undefined && locationSource !== 'phone' && locationSource !== 'device') ||
        (crewId === undefined && vehicleId === undefined && locationSource === undefined)) {
        throw new TripProblem(400, 'Give a crewId, vehicleId or locationSource');
      }
      return respond(200, await store.reassign(actor, tripId, {
        ...(crewId !== undefined ? { crewId: crewId as string } : {}),
        ...(vehicleId !== undefined ? { vehicleId: vehicleId as string | null } : {}),
        ...(locationSource !== undefined ? { locationSource: locationSource as LocationSource } : {}),
      }));
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
