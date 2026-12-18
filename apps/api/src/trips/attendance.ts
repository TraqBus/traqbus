// Boarding and drop-off marks (#115, ADR 0012). The trip's crew marks students; the trip's crew
// and dispatchers read the list. Marks are append-only events; a student's state is their latest
// event ('cleared' means unmarked). A guardian is notified when their child boards or gets off,
// only when the state actually changes, so a retried or repeated tap sends one push.
import type { Pool, PoolClient } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from './trip.ts';
import { TripProblem } from './postgres.ts';
import { readBody, respond } from './http.ts';
import { isId, isUuid } from './validation.ts';

export type MarkKind = 'boarded' | 'dropped' | 'absent' | 'cleared';
export type AttendanceState = 'boarded' | 'dropped' | 'absent' | null;
export type AttendanceRow = { studentId: string; rosterNumber: string; name: string | null; class: string | null; state: AttendanceState; at: number | null };
const KINDS = new Set<MarkKind>(['boarded', 'dropped', 'absent', 'cleared']);
// A mark taken offline may sync after the trip ends: a completed trip accepts marks until the day
// after its service date. A tap time ahead of the server clock is capped to it (a fast phone
// clock must not lose every mark).

export function attendanceStore(pool: Pool) {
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

  async function latest(client: Pool | PoolClient, schoolId: string, tripId: string, studentId: string) {
    const { rows } = await client.query<{ kind: MarkKind; recorded_at: string }>(
      `SELECT kind, recorded_at FROM attendance_events WHERE school_id = $1 AND trip_id = $2 AND student_id = $3
       ORDER BY recorded_at DESC, id DESC LIMIT 1`, [schoolId, tripId, studentId]);
    return rows[0] ? { kind: rows[0].kind, at: Number(rows[0].recorded_at) } : null;
  }

  return {
    async mark(actor: SchoolActor, tripId: string, studentId: string, kind: MarkKind, recordedAt: number,
      clientEventId: string, source: 'manual' | 'qr', now = Date.now()): Promise<{ state: AttendanceState; at: number | null }> {
      if (actor.role !== 'crew') throw new TripProblem(403, 'Action not allowed');
      recordedAt = Math.min(recordedAt, now);
      return transaction(async client => {
        // Lock the trip row so two marks for one trip serialize (state change and push decided once).
        const trip = await client.query<{ status: string; recent: boolean }>(
          `SELECT status, service_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 AS recent
           FROM trips WHERE school_id = $1 AND id = $2 AND crew_id = $3 FOR UPDATE`,
          [actor.schoolId, tripId, actor.userId]);
        const t = trip.rows[0];
        if (!t) throw new TripProblem(404, 'Trip not found');
        // A retry of a stored tap succeeds even after the window closes; a reused id for another
        // student or kind is a client bug.
        const seen = await client.query<{ trip_id: string; student_id: string; kind: string }>(
          'SELECT trip_id, student_id, kind FROM attendance_events WHERE school_id = $1 AND client_event_id = $2', [actor.schoolId, clientEventId]);
        if (seen.rows[0]) {
          const r = seen.rows[0];
          if (r.trip_id !== tripId || r.student_id !== studentId || r.kind !== kind) throw new TripProblem(409, 'This mark id was already used for a different mark');
          const current = await latest(client, actor.schoolId, tripId, studentId);
          const state = !current || current.kind === 'cleared' ? null : current.kind;
          return { state, at: state ? current!.at : null };
        }
        if (t.status === 'scheduled' && kind !== 'absent' && kind !== 'cleared') throw new TripProblem(409, 'Start the trip before marking boarding');
        if (t.status === 'completed' && !t.recent) throw new TripProblem(409, 'This trip is closed');
        if (t.status === 'cancelled') throw new TripProblem(409, 'Trip was cancelled');
        const onRoster = await client.query('SELECT 1 FROM trip_students WHERE school_id = $1 AND trip_id = $2 AND student_id = $3',
          [actor.schoolId, tripId, studentId]);
        if (!onRoster.rowCount) throw new TripProblem(404, 'Student is not on this trip');

        const before = await latest(client, actor.schoolId, tripId, studentId);
        const inserted = await client.query(
          `INSERT INTO attendance_events (school_id, trip_id, student_id, kind, source, recorded_at, recorded_by, client_event_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (school_id, client_event_id) DO NOTHING`,
          [actor.schoolId, tripId, studentId, kind, source, recordedAt, actor.userId, clientEventId]);
        const after = await latest(client, actor.schoolId, tripId, studentId);
        // Notify only a fresh event that changed the state to boarded or dropped (a late, older
        // offline mark that is not the latest does not notify).
        const changed = inserted.rowCount && after?.kind === kind && before?.kind !== kind;
        if (changed && (kind === 'boarded' || kind === 'dropped')) {
          await client.query(
            `INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key, payload) VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (school_id, dedupe_key) DO NOTHING`,
            [actor.schoolId, tripId, kind === 'boarded' ? 'student_boarded' : 'student_dropped', `attendance:${clientEventId}`,
              { studentId, at: recordedAt, eventId: clientEventId }]);
        }
        const state = !after || after.kind === 'cleared' ? null : after.kind;
        return { state, at: state ? after!.at : null };
      });
    },

    async list(actor: SchoolActor, tripId: string): Promise<AttendanceRow[]> {
      if (actor.role !== 'crew' && actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
      const trip = await pool.query('SELECT 1 FROM trips WHERE school_id = $1 AND id = $2 AND ($3 = \'dispatcher\' OR crew_id = $4)',
        [actor.schoolId, tripId, actor.role, actor.userId]);
      if (!trip.rowCount) throw new TripProblem(404, 'Trip not found');
      const { rows } = await pool.query<{ student_id: string; roster_number: string; name: string | null; class: string | null;
        kind: MarkKind | null; recorded_at: string | null }>(
        `SELECT ts.student_id, s.roster_number, s.name, s.class, last.kind, last.recorded_at
         FROM trip_students ts
         JOIN students s ON s.school_id = ts.school_id AND s.id = ts.student_id
         LEFT JOIN LATERAL (
           SELECT kind, recorded_at FROM attendance_events a
           WHERE a.school_id = ts.school_id AND a.trip_id = ts.trip_id AND a.student_id = ts.student_id
           ORDER BY recorded_at DESC, id DESC LIMIT 1
         ) last ON true
         WHERE ts.school_id = $1 AND ts.trip_id = $2
         ORDER BY s.roster_number COLLATE "C", ts.student_id COLLATE "C"`,
        [actor.schoolId, tripId]);
      return rows.map(r => {
        const state = r.kind === null || r.kind === 'cleared' ? null : r.kind;
        return { studentId: r.student_id, rosterNumber: r.roster_number, name: r.name, class: r.class, state, at: state ? Number(r.recorded_at) : null };
      });
    },
  };
}
export type AttendanceStore = ReturnType<typeof attendanceStore>;

export const ATTENDANCE_PATH = /^\/v1\/trips\/([^/]+)\/attendance$/;

export function attendanceHttp(store: AttendanceStore, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      const m = new URL(request.url).pathname.match(ATTENDANCE_PATH);
      const tripId = m ? decodeURIComponent(m[1]).toLowerCase() : ''; // stored UUIDs are lowercase
      if (!m || !isUuid(tripId)) return respond(404, { error: 'Not found' });
      if (request.method === 'GET') return respond(200, { students: await store.list(actor, tripId) });
      if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
      const { studentId, kind, recordedAt, clientEventId, source = 'manual' } = await readBody(request);
      if (!isId(studentId)) throw new TripProblem(400, 'Invalid student');
      if (typeof kind !== 'string' || !KINDS.has(kind as MarkKind)) throw new TripProblem(400, 'Invalid mark');
      if (!Number.isSafeInteger(recordedAt) || (recordedAt as number) < 0) throw new TripProblem(400, 'Invalid mark time');
      if (!isUuid(clientEventId)) throw new TripProblem(400, 'Invalid client event id');
      if (source !== 'manual' && source !== 'qr') throw new TripProblem(400, 'Invalid source');
      return respond(200, await store.mark(actor, tripId, studentId, kind as MarkKind, recordedAt as number, clientEventId, source));
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
