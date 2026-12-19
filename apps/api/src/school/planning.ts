// Planning around the timetable (ADR 0019): temporary route changes, holidays, absences parents tell
// us about, bus service dates, a child's trip history, office accounts and campuses.
import { readBody } from '../trips/http.ts';
import { TripProblem } from '../trips/postgres.ts';
import { isId, isUuid } from '../trips/validation.ts';
import { bad, day, missing, need, office, optionalId, path, TODAY, transaction, type Row } from './input.ts';
import { announce } from './messages.ts';
import { history } from './reports.ts';

// Office accounts per plan; operators add them (scripts/office.mjs). Null: no limit.
export const SEATS: Record<string, number | null> = { essential: 2, pro: 5, enterprise: null };
const ABSENCE_DAYS = 60;

const CHANGE = `SELECT c.id, c.route_id AS "routeId", r.name AS "routeName", s.name AS "stopName", u.name AS "useStopName",
  to_char(c.from_date, 'YYYY-MM-DD') AS "from", to_char(c.to_date, 'YYYY-MM-DD') AS "to", c.note
  FROM route_changes c JOIN routes r ON (r.school_id, r.id) = (c.school_id, c.route_id)
  LEFT JOIN route_stops s ON (s.school_id, s.route_id, s.id) = (c.school_id, c.route_id, c.stop_id)
  LEFT JOIN route_stops u ON (u.school_id, u.route_id, u.id) = (c.school_id, c.route_id, c.use_stop_id)`;
const SERVICE = `SELECT id, vehicle_id AS "vehicleId", to_char(due_on, 'YYYY-MM-DD') AS "dueOn", note, to_char(done_on, 'YYYY-MM-DD') AS "doneOn" FROM vehicle_services`;

export const PLANNING: Row[] = [
  ['GET', path('route-changes'), office, async ({ pool, actor }) => ({ changes: (await pool.query(
    `${CHANGE} WHERE c.school_id = $1 AND c.cancelled_at IS NULL AND c.to_date >= ${TODAY} ORDER BY c.from_date, r.name LIMIT 200`, [actor.schoolId])).rows })],
  // The route's parents are told at once, with the office's own words. The change's id is also the
  // message's, so a retry does neither twice.
  ['POST', path('route-changes'), office, async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const { id } = b;
    if (!isUuid(id) || !isId(b.routeId)) return bad('id must be a UUID and routeId a route');
    const routeId = b.routeId, stopId = optionalId(b.stopId, 'stop'), useStopId = optionalId(b.useStopId, 'stop'), note = need(b.note, 'Message', 500);
    const from = day(b.from, 'First day') ?? bad('Choose the first day'), to = day(b.to, 'Last day') ?? bad('Choose the last day');
    if (to < from || Date.parse(to) - Date.parse(from) > 92 * 86_400_000) bad('The last day must be within 92 days of the first');
    if (useStopId && (!stopId || stopId === useStopId)) bad('Choose a different stop to use instead');
    return transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`route-change:${actor.schoolId}:${routeId}`]);
      const { rows: [known] } = await db.query<{ route: boolean; stops: number; past: boolean }>(`SELECT EXISTS (SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 AND archived_at IS NULL) AS route,
        (SELECT count(*)::int FROM route_stops WHERE school_id = $1 AND route_id = $2 AND id = ANY($3::text[])) AS stops, $4::date < ${TODAY} AS past`,
        [actor.schoolId, routeId, [stopId, useStopId].filter(Boolean), to]);
      if (known.past) bad('The last day has already passed');
      if (!known.route || known.stops !== [stopId, useStopId].filter(Boolean).length) throw new TripProblem(422, 'That route or stop is not in this school');
      // stop_on follows one step, so no change may send a child to a stop another one closes.
      if ((await db.query(`SELECT 1 FROM route_changes WHERE school_id = $1 AND route_id = $2 AND id <> $3 AND cancelled_at IS NULL
        AND from_date <= $7::date AND to_date >= $6::date AND (stop_id = $5::text OR use_stop_id = $4::text)`, [actor.schoolId, routeId, id, stopId, useStopId, from, to])).rowCount) {
        throw new TripProblem(422, 'Another change on those days closes the stop you chose to use, or uses the stop you are closing. End that change first.');
      }
      const made = await db.query(`INSERT INTO route_changes (school_id, id, route_id, stop_id, use_stop_id, from_date, to_date, note, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`, [actor.schoolId, id, routeId, stopId, useStopId, from, to, note, actor.userId]);
      const recipients = await announce(db, actor, { id, kind: 'route_change', body: note, target: 'route', targetId: routeId });
      if (!made.rowCount && !(await db.query(`SELECT 1 FROM route_changes WHERE school_id = $1 AND id = $2
        AND (route_id, stop_id, use_stop_id, from_date, to_date) IS NOT DISTINCT FROM ($3::text, $4::text, $5::text, $6::date, $7::date)`, [actor.schoolId, id, routeId, stopId, useStopId, from, to])).rowCount) {
        throw new TripProblem(409, 'An earlier version of this change was already saved');
      }
      const { rows: [change] } = await db.query(`${CHANGE} WHERE c.school_id = $1 AND c.id = $2`, [actor.schoolId, id]);
      return { change, recipients: recipients ?? 0 };
    });
  }],
  // Going back to the usual route. Parents were told of the change, so they are told of this too.
  ['POST', path('route-changes/:id/cancel'), office, async ({ pool, actor, id, request }) => {
    const b = await readBody(request);
    const note = need(b.note, 'Message', 500);
    if (!isUuid(id) || !isUuid(b.messageId)) return missing();
    const messageId = b.messageId;
    return transaction(pool, async db => {
      const { rows: [gone] } = await db.query<{ route_id: string }>('UPDATE route_changes SET cancelled_at = now() WHERE school_id = $1 AND id = $2 AND cancelled_at IS NULL RETURNING route_id', [actor.schoolId, id]);
      if (!gone) {
        // Already ended, and parents were told then: a second press tells nobody again.
        return (await db.query('SELECT 1 FROM route_changes WHERE school_id = $1 AND id = $2', [actor.schoolId, id])).rowCount ? { recipients: 0 } : missing();
      }
      return { recipients: await announce(db, actor, { id: messageId, kind: 'route_change', body: note, target: 'route', targetId: gone.route_id }) ?? 0 };
    });
  }],

  ['GET', path('holidays'), ['dispatcher', 'guardian', 'crew'], async ({ pool, actor }) => ({ holidays: (await pool.query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, name FROM holidays WHERE school_id = $1 AND day >= ${TODAY} ORDER BY holidays.day LIMIT 200`, [actor.schoolId])).rows })],
  ['PUT', path('holidays/:id'), office, async ({ pool, actor, id, request }) => {
    const on = day(id, 'Holiday'), name = need((await readBody(request)).name, 'Name', 80);
    await pool.query('INSERT INTO holidays (school_id, day, name) VALUES ($1, $2, $3) ON CONFLICT (school_id, day) DO UPDATE SET name = EXCLUDED.name', [actor.schoolId, on, name]);
    return { day: on, name };
  }],
  ['DELETE', path('holidays/:id'), office, async ({ pool, actor, id }) =>
    (await pool.query('DELETE FROM holidays WHERE school_id = $1 AND day = $2', [actor.schoolId, day(id, 'Holiday')])).rowCount ? { deleted: true } : missing()],

  // A parent says their child will not ride on a day, or takes that back. The office and the crew see it.
  ['GET', path('absences'), ['dispatcher', 'guardian'], async ({ pool, actor, query }) => {
    if (actor.role === 'dispatcher') {
      return { absences: (await pool.query(`SELECT a.student_id AS "studentId", to_char(a.day, 'YYYY-MM-DD') AS day, a.told_at AS "toldAt" FROM student_absences a
        WHERE a.school_id = $1 AND a.day = coalesce($2::date, ${TODAY}) ORDER BY a.told_at LIMIT 2000`, [actor.schoolId, day(query.get('day'), 'Day')])).rows };
    }
    return { absences: (await pool.query(`SELECT a.student_id AS "studentId", to_char(a.day, 'YYYY-MM-DD') AS day, a.told_at AS "toldAt" FROM student_absences a
      JOIN guardian_links g ON (g.school_id, g.student_id) = (a.school_id, a.student_id) AND g.guardian_id = $2
      WHERE a.school_id = $1 AND a.day >= ${TODAY} ORDER BY a.day LIMIT 200`, [actor.schoolId, actor.userId])).rows };
  }],
  ['PUT', path('absences'), ['guardian'], async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const on = day(b.day, 'Day') ?? bad('Choose a day');
    if (!isId(b.studentId) || typeof b.absent !== 'boolean') return bad('studentId and absent are required');
    const { rows: [ok] } = await pool.query<{ mine: boolean; open: boolean }>(`SELECT EXISTS (SELECT 1 FROM guardian_links WHERE school_id = $1 AND student_id = $2 AND guardian_id = $3) AS mine,
      $4::date BETWEEN ${TODAY} AND ${TODAY} + ${ABSENCE_DAYS} AS open`, [actor.schoolId, b.studentId, actor.userId, on]);
    if (!ok.mine) return missing();
    if (!ok.open) bad(`Choose a day from today to ${ABSENCE_DAYS} days ahead`);
    await pool.query(b.absent ? 'INSERT INTO student_absences (school_id, student_id, day, told_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING'
      : 'DELETE FROM student_absences WHERE school_id = $1 AND student_id = $2 AND day = $3 AND $4::text IS NOT NULL', [actor.schoolId, b.studentId, on, actor.userId]);
    return { studentId: b.studentId, day: on, absent: b.absent };
  }],
  ['GET', path('history'), ['guardian'], async ({ pool, actor, query }) => {
    const studentId = query.get('studentId');
    if (!isId(studentId)) return bad('studentId is required');
    if (!(await pool.query('SELECT 1 FROM guardian_links WHERE school_id = $1 AND student_id = $2 AND guardian_id = $3', [actor.schoolId, studentId, actor.userId])).rowCount) missing();
    return { trips: await history(pool, actor.schoolId, studentId) };
  }],

  ['GET', path('services'), office, async ({ pool, actor }) => ({ services: (await pool.query(
    `${SERVICE} WHERE school_id = $1 AND (done_on IS NULL OR done_on > ${TODAY} - 366) ORDER BY done_on IS NOT NULL, vehicle_services.due_on LIMIT 1000`, [actor.schoolId])).rows })],
  ['PUT', path('services/:id'), office, async ({ pool, actor, id, request }) => {
    const b = await readBody(request);
    if (!isUuid(id) || !isId(b.vehicleId)) return bad('id must be a UUID and vehicleId a bus');
    const due = day(b.dueOn, 'Due date') ?? bad('Choose the date it is due');
    if (!(await pool.query('SELECT 1 FROM vehicles WHERE school_id = $1 AND id = $2', [actor.schoolId, b.vehicleId])).rowCount) throw new TripProblem(422, 'That bus is not in this school');
    await pool.query(`INSERT INTO vehicle_services (school_id, id, vehicle_id, due_on, note, done_on) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (school_id, id) DO UPDATE SET due_on = EXCLUDED.due_on, note = EXCLUDED.note, done_on = EXCLUDED.done_on`,
      [actor.schoolId, id, b.vehicleId, due, need(b.note, 'Work', 200), day(b.doneOn, 'Done date')]);
    return { service: (await pool.query(`${SERVICE} WHERE school_id = $1 AND id = $2`, [actor.schoolId, id])).rows[0] };
  }],

  // Who has an office account here, what each may do, and how many the plan allows.
  ['GET', path('office'), office, async ({ pool, actor }) => {
    const [school, people] = await Promise.all([
      pool.query<{ plan: string | null }>('SELECT plan FROM schools WHERE id = $1', [actor.schoolId]),
      pool.query(`SELECT user_id = $2 AS you, display_name AS name, office_role AS "officeRole" FROM school_members
        WHERE school_id = $1 AND role = 'dispatcher' AND revoked_at IS NULL ORDER BY display_name NULLS LAST, user_id LIMIT 500`, [actor.schoolId, actor.userId]),
    ]);
    const plan = school.rows[0]?.plan ?? null;
    return { you: actor.office, plan, seats: plan ? SEATS[plan] : null, people: people.rows };
  }],
  // Every campus this person has an office account in, with today at a glance. Reading across schools is
  // safe here because each row comes from a live membership of the person asking.
  ['GET', path('campuses'), office, async ({ pool, actor }) => ({ campuses: (await pool.query(
    `SELECT s.id AS "schoolId", coalesce(s.name, s.id) AS name,
        count(t.id) FILTER (WHERE t.status = 'active')::int AS running, count(t.id) FILTER (WHERE t.status = 'scheduled')::int AS "toStart",
        count(t.id) FILTER (WHERE t.status = 'completed')::int AS finished,
        (SELECT count(*)::int FROM complaints c WHERE c.school_id = s.id AND c.status = 'open') AS "openComplaints",
        (SELECT count(*)::int FROM panic_incidents p WHERE p.school_id = s.id AND p.resolved_at IS NULL) AS "openAlarms"
      FROM school_members m JOIN schools s ON s.id = m.school_id LEFT JOIN trips t ON t.school_id = s.id AND t.service_date = ${TODAY}
      WHERE m.user_id = $1 AND m.role = 'dispatcher' AND m.revoked_at IS NULL GROUP BY s.id, s.name ORDER BY name LIMIT 200`, [actor.userId])).rows })],
];
