// Routes, ordered stops and student stop assignments (ADR 0010). Dispatchers edit; dispatchers
// and crew read routes, only dispatchers read the stop roster. A route save replaces its stop list
// (with a version check); assignments are set per student, or replaced in bulk for imports.
import type { Pool, PoolClient } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { isClockTime, isId } from '../trips/validation.ts';

export const MAX_STOPS = 100;
export const MAX_ASSIGNMENTS = 1000;
// Route bodies are larger than trip bodies: 100 stops or 1000 assignments fit well inside this.
export const ROUTE_BODY_LIMIT = 131_072;

// time: when the bus is planned to be at the stop, school local time, HH:MM.
export type RouteStop = { id: string; name: string; lat: number; lng: number; time?: string | null };
export type Route = { id: string; name: string; version: number; stops: RouteStop[] };
export type PutOptions = { reassign?: Map<string, string>; version?: number; restore?: boolean };
export type Assignment = { studentId: string; stopId: string };

const isName = (v: unknown): v is string => typeof v === 'string' && v.trim().length >= 1 && v.length <= 120;
const isCoord = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;

function parseStops(value: unknown): RouteStop[] {
  if (!Array.isArray(value) || value.length > MAX_STOPS) throw new TripProblem(400, 'Invalid stops');
  const stops = value.map(s => {
    const { id, name, lat, lng, time = null } = (s ?? {}) as Record<string, unknown>;
    if (!isId(id) || !isName(name) || !isCoord(lat, 90) || !isCoord(lng, 180) || (time !== null && !isClockTime(time))) throw new TripProblem(400, 'Invalid stops');
    return { id, name: name.trim(), lat, lng, time };
  });
  if (new Set(stops.map(s => s.id)).size !== stops.length) throw new TripProblem(400, 'Duplicate stop id');
  return stops;
}

// { removedStopId: targetStopId }: move a removed stop's students in the same edit.
function parseReassign(value: unknown, stops: RouteStop[]): Map<string, string> {
  if (value === undefined || value === null) return new Map();
  if (typeof value !== 'object' || Array.isArray(value)) throw new TripProblem(400, 'Invalid reassign');
  const kept = new Set(stops.map(s => s.id));
  const map = new Map<string, string>();
  for (const [from, to] of Object.entries(value as Record<string, unknown>)) {
    if (!isId(from) || !isId(to) || kept.has(from) || !kept.has(to)) throw new TripProblem(400, 'Reassign must move a removed stop to a kept stop');
    map.set(from, to);
  }
  return map;
}

function parseAssignments(value: unknown): Assignment[] {
  if (!Array.isArray(value) || value.length > MAX_ASSIGNMENTS) throw new TripProblem(400, 'Invalid assignments');
  const list = value.map(a => {
    const { studentId, stopId } = (a ?? {}) as Record<string, unknown>;
    if (!isId(studentId) || !isId(stopId)) throw new TripProblem(400, 'Invalid assignments');
    return { studentId, stopId };
  });
  if (new Set(list.map(a => a.studentId)).size !== list.length) throw new TripProblem(400, 'A student can have one stop per route');
  return list;
}

export function routeStore(pool: Pool) {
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

  async function lockRoute(client: PoolClient, schoolId: string, routeId: string) {
    const route = await client.query('SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 AND archived_at IS NULL FOR UPDATE', [schoolId, routeId]);
    if (!route.rowCount) throw new TripProblem(404, 'Route not found');
  }

  async function stopsOf(db: Pool | PoolClient, schoolId: string, routeIds: string[]) {
    const { rows } = await db.query<{ route_id: string; id: string; name: string; latitude: number; longitude: number; time: string | null }>(
      `SELECT route_id, id, name, latitude, longitude, to_char(planned_time, 'HH24:MI') AS time FROM route_stops
       WHERE school_id = $1 AND route_id = ANY($2::text[]) ORDER BY route_id, position`,
      [schoolId, routeIds],
    );
    return rows;
  }

  return {
    async list(actor: SchoolActor): Promise<Route[]> {
      const { rows } = await pool.query<{ id: string; name: string; version: number }>(
        'SELECT id, name, version FROM routes WHERE school_id = $1 AND archived_at IS NULL ORDER BY name, id', [actor.schoolId]);
      const stops = await stopsOf(pool, actor.schoolId, rows.map(r => r.id));
      return rows.map(r => ({
        id: r.id,
        name: r.name,
        version: r.version,
        stops: stops.filter(s => s.route_id === r.id).map(s => ({ id: s.id, name: s.name, lat: s.latitude, lng: s.longitude, time: s.time })),
      }));
    },

    async put(actor: SchoolActor, routeId: string, name: string, stops: RouteStop[], options: PutOptions = {}): Promise<Route> {
      const reassign = options.reassign ?? new Map<string, string>();
      return transaction(async client => {
        const prior = await client.query<{ archived: boolean }>(
          'SELECT archived_at IS NOT NULL AS archived FROM routes WHERE school_id = $1 AND id = $2 FOR UPDATE', [actor.schoolId, routeId]);
        if (prior.rows[0]?.archived && !options.restore) throw new TripProblem(409, 'Route is archived; send restore: true to bring it back');
        // The upsert holds the row lock for the rest of the edit. Version is checked after it, so
        // two concurrent creates from the same stale copy cannot both pass.
        const { rows: [saved] } = await client.query<{ version: number }>(
          `INSERT INTO routes (school_id, id, name) VALUES ($1, $2, $3)
           ON CONFLICT (school_id, id) DO UPDATE SET name = EXCLUDED.name, archived_at = NULL, version = routes.version + 1
           RETURNING version`,
          [actor.schoolId, routeId, name],
        );
        // options.version is the version the client loaded; 0 means "I expect to create it".
        if (options.version !== undefined && saved.version !== options.version + 1) {
          throw new TripProblem(409, 'Route changed since it was loaded; reload and try again');
        }
        const keep = stops.map(s => s.id);
        // New stops must exist before students move onto them.
        for (const [position, s] of stops.entries()) {
          await client.query(
            `INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude, planned_time)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::time)
             ON CONFLICT (school_id, route_id, id) DO UPDATE
               SET position = EXCLUDED.position, name = EXCLUDED.name, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
                   planned_time = EXCLUDED.planned_time`,
            [actor.schoolId, routeId, s.id, position + MAX_STOPS * 10, s.name, s.lat, s.lng, s.time ?? null],
          );
        }
        for (const [from, to] of reassign) {
          await client.query('UPDATE student_stops SET stop_id = $4 WHERE school_id = $1 AND route_id = $2 AND stop_id = $3',
            [actor.schoolId, routeId, from, to]);
        }
        const stranded = await client.query<{ student_id: string; stop_id: string }>(
          `SELECT student_id, stop_id FROM student_stops
           WHERE school_id = $1 AND route_id = $2 AND NOT (stop_id = ANY($3::text[])) ORDER BY stop_id, student_id`,
          [actor.schoolId, routeId, keep],
        );
        if (stranded.rows.length > 0) {
          throw new RouteConflict('Move these students to another stop before removing their stop',
            stranded.rows.map(r => ({ studentId: r.student_id, stopId: r.stop_id })));
        }
        const { rowCount: inUse } = await client.query(
          `SELECT 1 FROM route_changes WHERE school_id = $1 AND route_id = $2 AND cancelled_at IS NULL AND to_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
             AND (NOT (stop_id = ANY($3::text[])) OR NOT (use_stop_id = ANY($3::text[]))) LIMIT 1`, [actor.schoolId, routeId, keep]);
        if (inUse) throw new TripProblem(422, 'A temporary change uses a stop you removed. End that change first.');
        await client.query('DELETE FROM route_stops WHERE school_id = $1 AND route_id = $2 AND NOT (id = ANY($3::text[]))',
          [actor.schoolId, routeId, keep]);
        // Stops were written at offset positions; compact to 0..n-1 in list order.
        await client.query(
          `UPDATE route_stops rs SET position = o.ord - 1
           FROM unnest($3::text[]) WITH ORDINALITY AS o (id, ord)
           WHERE rs.school_id = $1 AND rs.route_id = $2 AND rs.id = o.id`,
          [actor.schoolId, routeId, keep]);
        return { id: routeId, name, version: saved.version, stops };
      });
    },

    // Deletes an unused route, or archives one that trips have used (history keeps its route).
    async remove(actor: SchoolActor, routeId: string): Promise<'deleted' | 'archived' | undefined> {
      return transaction(async client => {
        // Lock first so a concurrent assignment write or trip publish cannot race the delete.
        const route = await client.query('SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 AND archived_at IS NULL FOR UPDATE',
          [actor.schoolId, routeId]);
        if (!route.rowCount) return undefined;
        const used = await client.query('SELECT 1 FROM trips WHERE school_id = $1 AND route_id = $2 LIMIT 1', [actor.schoolId, routeId]);
        if (used.rowCount) {
          await client.query('UPDATE routes SET archived_at = now() WHERE school_id = $1 AND id = $2', [actor.schoolId, routeId]);
          return 'archived';
        }
        const assigned = await client.query<{ student_id: string; stop_id: string }>(
          'SELECT student_id, stop_id FROM student_stops WHERE school_id = $1 AND route_id = $2 ORDER BY stop_id, student_id',
          [actor.schoolId, routeId]);
        if (assigned.rows.length > 0) {
          throw new RouteConflict('Unassign these students before deleting the route',
            assigned.rows.map(r => ({ studentId: r.student_id, stopId: r.stop_id })));
        }
        await client.query('DELETE FROM routes WHERE school_id = $1 AND id = $2', [actor.schoolId, routeId]);
        return 'deleted';
      });
    },

    async assignments(actor: SchoolActor, routeId: string): Promise<Assignment[]> {
      const route = await pool.query('SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 AND archived_at IS NULL', [actor.schoolId, routeId]);
      if (!route.rowCount) throw new TripProblem(404, 'Route not found');
      const { rows } = await pool.query<{ student_id: string; stop_id: string }>(
        'SELECT student_id, stop_id FROM student_stops WHERE school_id = $1 AND route_id = $2 ORDER BY student_id',
        [actor.schoolId, routeId]);
      return rows.map(r => ({ studentId: r.student_id, stopId: r.stop_id }));
    },

    async putAssignments(actor: SchoolActor, routeId: string, list: Assignment[]): Promise<Assignment[]> {
      return transaction(async client => {
        await lockRoute(client, actor.schoolId, routeId);
        await client.query('DELETE FROM student_stops WHERE school_id = $1 AND route_id = $2', [actor.schoolId, routeId]);
        const { rowCount } = await client.query(
          `INSERT INTO student_stops (school_id, route_id, student_id, stop_id)
           SELECT $1, $2, a.student_id, a.stop_id
           FROM unnest($3::text[], $4::text[]) AS a (student_id, stop_id)
           JOIN students st ON st.school_id = $1 AND st.id = a.student_id
           JOIN route_stops rs ON rs.school_id = $1 AND rs.route_id = $2 AND rs.id = a.stop_id`,
          [actor.schoolId, routeId, list.map(a => a.studentId), list.map(a => a.stopId)],
        );
        if (rowCount !== list.length) throw new TripProblem(422, 'Unknown student or a stop not on this route');
        return list;
      });
    },

    // One student: set (stopId) or clear (null) their stop on this route.
    async assignOne(actor: SchoolActor, routeId: string, studentId: string, stopId: string | null): Promise<void> {
      return transaction(async client => {
        await lockRoute(client, actor.schoolId, routeId);
        if (stopId === null) {
          await client.query('DELETE FROM student_stops WHERE school_id = $1 AND route_id = $2 AND student_id = $3', [actor.schoolId, routeId, studentId]);
          return;
        }
        const { rowCount } = await client.query(
          `INSERT INTO student_stops (school_id, route_id, student_id, stop_id)
           SELECT $1, $2, st.id, rs.id FROM students st
           JOIN route_stops rs ON rs.school_id = $1 AND rs.route_id = $2 AND rs.id = $4
           WHERE st.school_id = $1 AND st.id = $3
           ON CONFLICT (school_id, route_id, student_id) DO UPDATE SET stop_id = EXCLUDED.stop_id`,
          [actor.schoolId, routeId, studentId, stopId]);
        if (rowCount !== 1) throw new TripProblem(422, 'Unknown student or a stop not on this route');
      });
    },
  };
}

export class RouteConflict extends TripProblem {
  readonly students: Assignment[];
  constructor(message: string, students: Assignment[]) {
    super(409, message);
    this.students = students;
  }
}

export type RouteStore = ReturnType<typeof routeStore>;

// Crew may read routes and stops; which student goes to which stop is dispatcher-only.
const READERS = new Set<SchoolActor['role']>(['dispatcher', 'crew']);

export function routeHttp(store: RouteStore, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      const path = new URL(request.url).pathname;
      const read = request.method === 'GET';
      const roster = path.includes('/assignments');
      const allowed = read && !roster ? READERS.has(actor.role) : actor.role === 'dispatcher';
      if (!allowed) return respond(403, { error: 'Action not allowed' });

      if (path === '/v1/routes') {
        if (!read) return respond(405, { error: 'Method not allowed' });
        return respond(200, { routes: await store.list(actor) });
      }
      const match = path.match(/^\/v1\/routes\/([^/]+)(\/assignments(?:\/([^/]+))?)?$/);
      const routeId = match ? decodeURIComponent(match[1]) : '';
      if (!match || !isId(routeId)) return respond(404, { error: 'Not found' });

      if (match[3] !== undefined) {
        const studentId = decodeURIComponent(match[3]);
        if (!isId(studentId)) return respond(404, { error: 'Not found' });
        if (request.method === 'DELETE') {
          await store.assignOne(actor, routeId, studentId, null);
          return respond(200, { studentId, stopId: null });
        }
        if (request.method !== 'PUT') return respond(405, { error: 'Method not allowed' });
        const { stopId } = await readBody(request);
        if (!isId(stopId)) throw new TripProblem(400, 'Invalid stop');
        await store.assignOne(actor, routeId, studentId, stopId);
        return respond(200, { studentId, stopId });
      }
      if (match[2]) {
        if (read) return respond(200, { assignments: await store.assignments(actor, routeId) });
        if (request.method !== 'PUT') return respond(405, { error: 'Method not allowed' });
        const { assignments } = await readBody(request, ROUTE_BODY_LIMIT);
        return respond(200, { assignments: await store.putAssignments(actor, routeId, parseAssignments(assignments)) });
      }
      if (request.method === 'PUT') {
        const { name, stops, reassign, version, restore = false } = await readBody(request, ROUTE_BODY_LIMIT);
        if (!isName(name)) throw new TripProblem(400, 'Invalid route name');
        if (version !== undefined && !(Number.isSafeInteger(version) && (version as number) >= 0)) throw new TripProblem(400, 'Invalid version');
        if (typeof restore !== 'boolean') throw new TripProblem(400, 'Invalid restore');
        const parsed = parseStops(stops);
        return respond(200, { route: await store.put(actor, routeId, name.trim(), parsed,
          { reassign: parseReassign(reassign, parsed), version: version as number | undefined, restore }) });
      }
      if (request.method === 'DELETE') {
        const outcome = await store.remove(actor, routeId);
        return outcome ? respond(200, { [outcome]: true }) : respond(404, { error: 'Not found' });
      }
      return respond(405, { error: 'Method not allowed' });
    } catch (error) {
      if (error instanceof RouteConflict) return respond(409, { error: error.message, students: error.students });
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
