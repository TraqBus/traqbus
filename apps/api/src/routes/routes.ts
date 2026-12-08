// Routes, ordered stops and student stop assignments (ADR 0010). Dispatchers edit; dispatchers
// and crew read. Each write replaces the whole list in one transaction, so edits are idempotent.
import type { Pool, PoolClient } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { isId } from '../trips/validation.ts';

export const MAX_STOPS = 100;
export const MAX_ASSIGNMENTS = 1000;

export type RouteStop = { id: string; name: string; lat: number; lng: number };
export type Route = { id: string; name: string; stops: RouteStop[] };
export type Assignment = { studentId: string; stopId: string };

const isName = (v: unknown): v is string => typeof v === 'string' && v.trim().length >= 1 && v.length <= 120;
const isCoord = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;

function parseStops(value: unknown): RouteStop[] {
  if (!Array.isArray(value) || value.length > MAX_STOPS) throw new TripProblem(400, 'Invalid stops');
  const stops = value.map(s => {
    const { id, name, lat, lng } = (s ?? {}) as Record<string, unknown>;
    if (!isId(id) || !isName(name) || !isCoord(lat, 90) || !isCoord(lng, 180)) throw new TripProblem(400, 'Invalid stops');
    return { id, name: name.trim(), lat, lng };
  });
  if (new Set(stops.map(s => s.id)).size !== stops.length) throw new TripProblem(400, 'Duplicate stop id');
  return stops;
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

  async function stopsOf(db: Pool | PoolClient, schoolId: string, routeIds: string[]) {
    const { rows } = await db.query<{ route_id: string; id: string; name: string; latitude: number; longitude: number }>(
      `SELECT route_id, id, name, latitude, longitude FROM route_stops
       WHERE school_id = $1 AND route_id = ANY($2::text[]) ORDER BY route_id, position`,
      [schoolId, routeIds],
    );
    return rows;
  }

  return {
    async list(actor: SchoolActor): Promise<Route[]> {
      const { rows } = await pool.query<{ id: string; name: string }>(
        'SELECT id, name FROM routes WHERE school_id = $1 ORDER BY name, id', [actor.schoolId]);
      const stops = await stopsOf(pool, actor.schoolId, rows.map(r => r.id));
      return rows.map(r => ({
        id: r.id,
        name: r.name,
        stops: stops.filter(s => s.route_id === r.id).map(s => ({ id: s.id, name: s.name, lat: s.latitude, lng: s.longitude })),
      }));
    },

    async put(actor: SchoolActor, routeId: string, name: string, stops: RouteStop[]): Promise<Route> {
      return transaction(async client => {
        await client.query(
          `INSERT INTO routes (school_id, id, name) VALUES ($1, $2, $3)
           ON CONFLICT (school_id, id) DO UPDATE SET name = EXCLUDED.name`,
          [actor.schoolId, routeId, name],
        );
        // Serialise concurrent edits of the same route.
        await client.query('SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 FOR UPDATE', [actor.schoolId, routeId]);
        const keep = stops.map(s => s.id);
        const stranded = await client.query<{ student_id: string; stop_id: string }>(
          `SELECT student_id, stop_id FROM student_stops
           WHERE school_id = $1 AND route_id = $2 AND NOT (stop_id = ANY($3::text[])) ORDER BY stop_id, student_id`,
          [actor.schoolId, routeId, keep],
        );
        if (stranded.rows.length > 0) {
          throw new RouteConflict('Move these students to another stop before removing their stop',
            stranded.rows.map(r => ({ studentId: r.student_id, stopId: r.stop_id })));
        }
        await client.query('DELETE FROM route_stops WHERE school_id = $1 AND route_id = $2 AND NOT (id = ANY($3::text[]))',
          [actor.schoolId, routeId, keep]);
        for (const [position, s] of stops.entries()) {
          await client.query(
            `INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (school_id, route_id, id) DO UPDATE
               SET position = EXCLUDED.position, name = EXCLUDED.name, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude`,
            [actor.schoolId, routeId, s.id, position, s.name, s.lat, s.lng],
          );
        }
        return { id: routeId, name, stops };
      });
    },

    async remove(actor: SchoolActor, routeId: string): Promise<boolean> {
      return transaction(async client => {
        const used = await client.query('SELECT 1 FROM trips WHERE school_id = $1 AND route_id = $2 LIMIT 1', [actor.schoolId, routeId]);
        if (used.rowCount) throw new TripProblem(409, 'Route is used by trips; rename it instead of deleting');
        const assigned = await client.query<{ student_id: string; stop_id: string }>(
          'SELECT student_id, stop_id FROM student_stops WHERE school_id = $1 AND route_id = $2 ORDER BY stop_id, student_id',
          [actor.schoolId, routeId]);
        if (assigned.rows.length > 0) {
          throw new RouteConflict('Unassign these students before deleting the route',
            assigned.rows.map(r => ({ studentId: r.student_id, stopId: r.stop_id })));
        }
        const { rowCount } = await client.query('DELETE FROM routes WHERE school_id = $1 AND id = $2', [actor.schoolId, routeId]);
        return (rowCount ?? 0) > 0;
      });
    },

    async assignments(actor: SchoolActor, routeId: string): Promise<Assignment[]> {
      const { rows } = await pool.query<{ student_id: string; stop_id: string }>(
        'SELECT student_id, stop_id FROM student_stops WHERE school_id = $1 AND route_id = $2 ORDER BY student_id',
        [actor.schoolId, routeId]);
      return rows.map(r => ({ studentId: r.student_id, stopId: r.stop_id }));
    },

    async putAssignments(actor: SchoolActor, routeId: string, list: Assignment[]): Promise<Assignment[]> {
      return transaction(async client => {
        const route = await client.query('SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 FOR UPDATE', [actor.schoolId, routeId]);
        if (!route.rowCount) throw new TripProblem(404, 'Route not found');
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

const READERS = new Set<SchoolActor['role']>(['dispatcher', 'crew']);

export function routeHttp(store: RouteStore, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      const path = new URL(request.url).pathname;
      const read = request.method === 'GET';
      if (read ? !READERS.has(actor.role) : actor.role !== 'dispatcher') return respond(403, { error: 'Action not allowed' });

      if (path === '/v1/routes') {
        if (!read) return respond(405, { error: 'Method not allowed' });
        return respond(200, { routes: await store.list(actor) });
      }
      const match = path.match(/^\/v1\/routes\/([^/]+)(\/assignments)?$/);
      const routeId = match ? decodeURIComponent(match[1]) : '';
      if (!match || !isId(routeId)) return respond(404, { error: 'Not found' });

      if (match[2]) {
        if (read) return respond(200, { assignments: await store.assignments(actor, routeId) });
        if (request.method !== 'PUT') return respond(405, { error: 'Method not allowed' });
        const { assignments } = await readBody(request);
        return respond(200, { assignments: await store.putAssignments(actor, routeId, parseAssignments(assignments)) });
      }
      if (request.method === 'PUT') {
        const { name, stops } = await readBody(request);
        if (!isName(name)) throw new TripProblem(400, 'Invalid route name');
        return respond(200, { route: await store.put(actor, routeId, name.trim(), parseStops(stops)) });
      }
      if (request.method === 'DELETE') {
        return (await store.remove(actor, routeId)) ? respond(200, { deleted: true }) : respond(404, { error: 'Not found' });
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
