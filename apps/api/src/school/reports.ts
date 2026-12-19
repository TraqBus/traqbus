// Reports for the office (ADR 0018): rows for a range of service dates, shown as a table and saved as
// CSV by the office app. Column names are the keys; the app translates them.
import type { Pool } from 'pg';
import { TripProblem } from '../trips/postgres.ts';
import { isServiceDate } from '../trips/validation.ts';

export const MAX_DAYS = 92;
const MAX_ROWS = 20_000;
const at = (c: string) => `to_char(${c} AT TIME ZONE 'Asia/Kolkata', 'HH24:MI')`;
const LATE = `greatest(0, round(extract(epoch FROM (t.started_at - ((t.service_date + t.planned_start) AT TIME ZONE 'Asia/Kolkata'))) / 60))::int`;
const JOINS = `LEFT JOIN routes r ON (r.school_id, r.id) = (t.school_id, t.route_id)
  LEFT JOIN vehicles v ON (v.school_id, v.id) = (t.school_id, t.vehicle_id)
  LEFT JOIN school_members m ON (m.school_id, m.user_id, m.role) = (t.school_id, t.crew_id, 'crew')`;
const DAYS = 't.school_id = $1 AND t.service_date BETWEEN $2::date AND $3::date';
const TRIP = `to_char(t.service_date, 'YYYY-MM-DD') AS date, r.name AS route, v.registration AS bus`;
// Each child on each trip with their last mark of every kind (an undone mark does not count).
const MARKS = `trips t JOIN trip_students ts ON (ts.school_id, ts.trip_id) = (t.school_id, t.id)
  JOIN students s ON (s.school_id, s.id) = (ts.school_id, ts.student_id)
  LEFT JOIN LATERAL (
    SELECT (array_agg(a.kind ORDER BY a.recorded_at DESC, a.id DESC))[1] AS last,
      max(a.recorded_at) FILTER (WHERE a.kind = 'boarded') AS boarded, max(a.recorded_at) FILTER (WHERE a.kind = 'dropped') AS dropped
    FROM attendance_events a WHERE a.school_id = t.school_id AND a.trip_id = t.id AND a.student_id = ts.student_id
      AND a.id > coalesce((SELECT max(c.id) FROM attendance_events c WHERE c.school_id = t.school_id AND c.trip_id = t.id
        AND c.student_id = ts.student_id AND c.kind = 'cleared'), 0)
  ) a ON true ${JOINS}`;
const MARK = `${TRIP}, s.roster_number AS roll, s.name AS student, s.class, coalesce(a.last, 'unmarked') AS mark`;

const REPORTS: Record<string, string> = {
  trips: `SELECT ${TRIP}, m.display_name AS crew, t.status, to_char(t.planned_start, 'HH24:MI') AS planned, ${at('t.started_at')} AS started, ${at('t.ended_at')} AS ended,
      round(extract(epoch FROM (t.ended_at - t.started_at)) / 60)::int AS minutes,
      count(ts.student_id)::int AS students, count(*) FILTER (WHERE x.boarded)::int AS boarded, count(*) FILTER (WHERE x.absent)::int AS absent
    FROM trips t ${JOINS} LEFT JOIN trip_students ts ON (ts.school_id, ts.trip_id) = (t.school_id, t.id)
    LEFT JOIN LATERAL (SELECT a.kind IN ('boarded', 'dropped') AS boarded, a.kind = 'absent' AS absent FROM attendance_events a
      WHERE a.school_id = t.school_id AND a.trip_id = t.id AND a.student_id = ts.student_id ORDER BY a.recorded_at DESC, a.id DESC LIMIT 1) x ON true
    WHERE ${DAYS} GROUP BY t.school_id, t.id, r.name, v.registration, m.display_name ORDER BY t.service_date, t.planned_start NULLS LAST, t.id`,
  delays: `SELECT ${TRIP}, m.display_name AS crew, to_char(t.planned_start, 'HH24:MI') AS planned, ${at('t.started_at')} AS started, ${LATE} AS "lateStart", t.delay_minutes AS reported, t.delay_note AS note
    FROM trips t ${JOINS} WHERE ${DAYS} AND t.status <> 'cancelled' AND (t.delay_minutes > 0 OR ${LATE} > 5) ORDER BY t.service_date, t.planned_start NULLS LAST, t.id`,
  attendance: `SELECT ${MARK}, to_char(to_timestamp(a.boarded / 1000.0) AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') AS "boardedAt", to_char(to_timestamp(a.dropped / 1000.0) AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') AS "droppedAt"
    FROM ${MARKS} WHERE ${DAYS} AND t.status IN ('active', 'completed') ORDER BY t.service_date, r.name, t.id, s.roster_number`,
  missed: `SELECT ${MARK} FROM ${MARKS} WHERE ${DAYS} AND t.status = 'completed' AND coalesce(a.last, 'unmarked') NOT IN ('boarded', 'dropped')
    ORDER BY t.service_date, r.name, t.id, s.roster_number`,
  issues: `SELECT * FROM (
      SELECT ${TRIP}, ${at('i.created_at')} AS time, 'issue.' || i.category AS kind, m.display_name AS crew, NULL::int AS value, i.note, ${at('i.resolved_at')} AS closed
        FROM vehicle_issues i JOIN trips t ON (t.school_id, t.id) = (i.school_id, i.trip_id) ${JOINS} WHERE ${DAYS}
      UNION ALL SELECT ${TRIP}, ${at('a.opened_at')}, 'alert.' || a.kind, m.display_name, a.value, NULL, ${at('a.closed_at')}
        FROM trip_alerts a JOIN trips t ON (t.school_id, t.id) = (a.school_id, a.trip_id) ${JOINS} WHERE ${DAYS}) u ORDER BY date, time`,
  complaints: `SELECT to_char(c.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS date, 'category.' || c.category AS category, s.name AS student, s.class, c.body, c.status, c.response,
      round(extract(epoch FROM (c.first_response_at - c.created_at)) / 3600, 1)::float8 AS "replyHours", round(extract(epoch FROM (c.resolved_at - c.created_at)) / 3600, 1)::float8 AS "resolveHours"
    FROM complaints c LEFT JOIN students s ON (s.school_id, s.id) = (c.school_id, c.student_id)
    WHERE c.school_id = $1 AND (c.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2::date AND $3::date ORDER BY c.created_at`,
  routes: `SELECT coalesce(r.name, '-') AS route, count(*)::int AS trips, count(*) FILTER (WHERE t.status = 'completed')::int AS completed, count(*) FILTER (WHERE t.status = 'cancelled')::int AS cancelled,
      round(100.0 * count(*) FILTER (WHERE ${LATE} <= 5) / nullif(count(${LATE}), 0))::int AS "onTimePercent",
      round(avg(${LATE}), 1)::float8 AS "averageLate", round(avg(extract(epoch FROM (t.ended_at - t.started_at)) / 60))::int AS "averageMinutes"
    FROM trips t ${JOINS} WHERE ${DAYS} GROUP BY t.route_id, r.name ORDER BY r.name NULLS LAST`,
};

export async function report(pool: Pool, schoolId: string, kind: string, from: string | null, to: string | null) {
  const sql = Object.hasOwn(REPORTS, kind) ? REPORTS[kind] : undefined;
  if (!sql) throw new TripProblem(404, 'Not found');
  if (!isServiceDate(from) || !isServiceDate(to) || from > to) throw new TripProblem(400, 'Choose a first and a last day');
  if (Date.parse(to) - Date.parse(from) >= MAX_DAYS * 86_400_000) throw new TripProblem(400, `Choose at most ${MAX_DAYS} days`);
  const { rows, fields } = await pool.query(`${sql} LIMIT ${MAX_ROWS + 1}`, [schoolId, from, to]);
  return { columns: fields.map(f => f.name), rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS };
}
