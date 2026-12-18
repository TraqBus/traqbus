// Roster CSV import (#116, ADR 0013). The dispatcher uploads the school's CSV; the server plans
// it against the current roster and returns a row-by-row report. With apply, the same plan is
// carried out in one transaction: every valid row or none. Students are added and matched by roll
// number and never deleted; a name or class in the file is set, a blank cell keeps it; stop
// assignments are set for the routes named; guardian phones are replaced per student only when the
// file has phone columns.
import { createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { nameKey, planImport, type Existing, type KeyType, type Plan } from './plan.ts';

// 5000 rows of roll, two route/stop pairs and two phones fit well within 2 MB.
export const IMPORT_BODY_LIMIT = 2_097_152;
const newStudentId = () => 'stu_' + randomBytes(12).toString('base64url');

async function load(db: Pool | PoolClient, schoolId: string): Promise<Existing> {
  const [school, students, routes, stops, phones] = await Promise.all([
    db.query<{ roster_key: KeyType | null }>('SELECT roster_key FROM schools WHERE id = $1', [schoolId]),
    db.query<{ id: string; roster_number: string; name: string | null; class: string | null }>(
      'SELECT id, roster_number, name, class FROM students WHERE school_id = $1', [schoolId]),
    db.query<{ route_id: string; route_name: string; stop_id: string | null; stop_name: string | null }>(
      `SELECT r.id AS route_id, r.name AS route_name, s.id AS stop_id, s.name AS stop_name
       FROM routes r LEFT JOIN route_stops s ON s.school_id = r.school_id AND s.route_id = r.id
       WHERE r.school_id = $1 AND r.archived_at IS NULL`, [schoolId]),
    db.query<{ student_id: string; route_id: string; stop_id: string }>('SELECT student_id, route_id, stop_id FROM student_stops WHERE school_id = $1', [schoolId]),
    db.query<{ student_id: string; phone: string }>('SELECT student_id, phone FROM guardian_contacts WHERE school_id = $1', [schoolId]),
  ]);
  const byRoute = new Map<string, { name: string; stops: Map<string, string>; dupStop: Set<string> }>();
  for (const r of routes.rows) {
    const route = byRoute.get(r.route_id) ?? { name: r.route_name, stops: new Map(), dupStop: new Set() };
    byRoute.set(r.route_id, route);
    if (r.stop_id && r.stop_name) {
      const k = nameKey(r.stop_name);
      if (route.stops.has(k)) route.dupStop.add(k); else route.stops.set(k, r.stop_id);
    }
  }
  const routeMap: Existing['routes'] = new Map();
  for (const [id, r] of byRoute) {
    // Two stops with one name on a route cannot be told apart by name: leave that name unmatched.
    for (const k of r.dupStop) r.stops.delete(k);
    const k = nameKey(r.name);
    routeMap.set(k, routeMap.has(k) ? 'ambiguous' : { id, stops: r.stops });
  }
  const contacts = new Map<string, Set<string>>();
  for (const p of phones.rows) contacts.set(p.student_id, (contacts.get(p.student_id) ?? new Set()).add(p.phone));
  return {
    rosterKey: school.rows[0]?.roster_key ?? null,
    students: new Map(students.rows.map(s => [s.roster_number, s.id])),
    routes: routeMap,
    stops: new Map(stops.rows.map(s => [`${s.student_id}|${s.route_id}`, s.stop_id])),
    phones: contacts,
    details: new Map(students.rows.map(s => [s.id, { name: s.name, class: s.class }])),
  };
}

// planHash: a fingerprint of the report the dispatcher saw. Apply must send it back, and is refused
// if the plan is different now (someone changed the roster in between), so nothing unreviewed is written.
export type ImportResult = Omit<Plan, 'apply'> & { applied: boolean; planHash: string };
// The fingerprint covers what the plan does (codes and values), not its English wording, so a
// copy fix in the catalog does not invalidate a preview the dispatcher is looking at.
const hashOf = (p: Omit<Plan, 'apply'>) => createHash('sha256')
  .update(JSON.stringify([p.rows.map(({ errors: _e, warnings: _w, changes: _c, ...r }) => r), p.notInFile, p.phonesRemoved])).digest('hex');

export function rosterImport(pool: Pool) {
  return {
    async run(actor: SchoolActor, csv: string, apply: boolean, expectedHash?: string): Promise<ImportResult> {
      if (actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
      if (!apply) {
        const { apply: _, ...report } = planImport(csv, await load(pool, actor.schoolId));
        return { ...report, applied: false, planHash: hashOf(report) };
      }
      if (!expectedHash) throw new TripProblem(400, 'Preview the file before importing it');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // One import per school at a time; the plan is made inside the lock, from the current roster.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['roster-import:' + actor.schoolId]);
        const plan = planImport(csv, await load(client, actor.schoolId));
        const { apply: rows, ...report } = plan;
        // Nothing is written if any row has an error: the dispatcher fixes the file and retries.
        if (plan.fileError || plan.summary.error > 0) {
          await client.query('ROLLBACK');
          return { ...report, applied: false, planHash: hashOf(report) };
        }
        if (hashOf(report) !== expectedHash) {
          await client.query('ROLLBACK');
          throw new TripProblem(409, 'The roster changed since your preview. Preview the file again.');
        }
        // The first import fixes how this school's students are matched from now on.
        await client.query('UPDATE schools SET roster_key = $2 WHERE id = $1 AND roster_key IS NULL', [actor.schoolId, plan.keyType]);
        // Set-based writes (one statement each), so a 5000-row file is a handful of round trips.
        const ids = rows.map(r => r.studentId ?? newStudentId());
        const fresh = rows.flatMap((r, i) => (r.studentId ? [] : [{ id: ids[i], ...r }]));
        if (fresh.length) {
          await client.query(
            `INSERT INTO students (school_id, id, roster_number, name, class)
             SELECT $1, id, roll, name, cls FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS f(id, roll, name, cls)`,
            [actor.schoolId, fresh.map(f => f.id), fresh.map(f => f.roll), fresh.map(f => f.name), fresh.map(f => f.cls)]);
        }
        // A blank cell (null) keeps the stored name or class.
        const named = rows.filter(r => r.studentId && (r.name || r.cls));
        if (named.length) {
          await client.query(
            `UPDATE students s SET name = coalesce(f.name, s.name), class = coalesce(f.cls, s.class)
             FROM unnest($2::text[], $3::text[], $4::text[]) AS f(id, name, cls)
             WHERE s.school_id = $1 AND s.id = f.id AND (s.name, s.class) IS DISTINCT FROM (coalesce(f.name, s.name), coalesce(f.cls, s.class))`,
            [actor.schoolId, named.map(r => r.studentId), named.map(r => r.name), named.map(r => r.cls)]);
        }
        const stops = rows.flatMap((r, i) => r.stops.map(st => ({ student: ids[i], ...st })));
        if (stops.length) {
          await client.query(
            `INSERT INTO student_stops (school_id, route_id, student_id, stop_id)
             SELECT $1, route, student, stop FROM unnest($2::text[], $3::text[], $4::text[]) AS a(route, student, stop)
             ON CONFLICT (school_id, route_id, student_id) DO UPDATE SET stop_id = excluded.stop_id
             WHERE student_stops.stop_id IS DISTINCT FROM excluded.stop_id`,
            [actor.schoolId, stops.map(a => a.routeId), stops.map(a => a.student), stops.map(a => a.stopId)]);
        }
        // Phones: only for students in a file that has phone columns; their set becomes the file's.
        const withPhones = rows.flatMap((r, i) => (r.phones ? [ids[i]] : []));
        if (withPhones.length) {
          const pairs = rows.flatMap((r, i) => (r.phones ?? []).map(phone => ({ student: ids[i], phone })));
          const students = pairs.map(q => q.student), phones = pairs.map(q => q.phone);
          await client.query(
            `DELETE FROM guardian_contacts g WHERE g.school_id = $1 AND g.student_id = ANY($2::text[])
               AND NOT EXISTS (SELECT 1 FROM unnest($3::text[], $4::text[]) AS k(student, phone) WHERE k.student = g.student_id AND k.phone = g.phone)`,
            [actor.schoolId, withPhones, students, phones]);
          if (pairs.length) {
            await client.query(
              `INSERT INTO guardian_contacts (school_id, student_id, phone)
               SELECT $1, student, phone FROM unnest($2::text[], $3::text[]) AS k(student, phone) ON CONFLICT DO NOTHING`,
              [actor.schoolId, students, phones]);
          }
        }
        await client.query('COMMIT');
        return { ...report, applied: true, planHash: hashOf(report) };
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        // A concurrent change between plan and write (a roll number added, a stop removed by a route edit).
        const code = (error as { code?: string }).code;
        if (code === '23505' || code === '23503') throw new TripProblem(409, 'The roster changed during the import. Preview the file again.');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
export type RosterImport = ReturnType<typeof rosterImport>;

export function rosterImportHttp(store: RosterImport, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
      const { csv, apply = false, planHash } = await readBody(request, IMPORT_BODY_LIMIT);
      if (typeof csv !== 'string' || typeof apply !== 'boolean' || (planHash !== undefined && (typeof planHash !== 'string' || !/^[0-9a-f]{64}$/.test(planHash)))) {
        throw new TripProblem(400, 'Send csv as text, apply as true or false, and the planHash from the preview');
      }
      return respond(200, await store.run(actor, csv, apply, planHash));
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
