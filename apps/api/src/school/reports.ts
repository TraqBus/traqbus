// Reports for the office (ADR 0018): rows for a range of service dates, shown as a table and saved as
// CSV by the office app. Column names are the keys; the app translates them.
import type { Pool } from 'pg';
import { TripProblem } from '../trips/postgres.ts';
import { isServiceDate } from '../trips/validation.ts';

export const MAX_DAYS = 92;
const MAX_ROWS = 20_000;
const at = (c: string) => `to_char(${c} AT TIME ZONE 'Asia/Kolkata', 'HH24:MI')`;
// Null when the trip never started or had no planned time: greatest(0, NULL) would count it as on time.
const LATE = `(CASE WHEN t.started_at IS NOT NULL AND t.planned_start IS NOT NULL THEN greatest(0, round(extract(epoch FROM (t.started_at - ((t.service_date + t.planned_start) AT TIME ZONE 'Asia/Kolkata'))) / 60))::int END)`;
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
  // How the office answers: an open complaint with no reply after two days counts as overdue.
  complaintSummary: `SELECT 'category.' || c.category AS category, count(*)::int AS complaints, count(*) FILTER (WHERE c.status <> 'resolved')::int AS open,
      count(*) FILTER (WHERE c.first_response_at IS NULL AND c.created_at < now() - interval '2 days')::int AS overdue,
      round(avg(extract(epoch FROM (c.first_response_at - c.created_at))) / 3600, 1)::float8 AS "replyHours", round(avg(extract(epoch FROM (c.resolved_at - c.created_at))) / 3600, 1)::float8 AS "resolveHours"
    FROM complaints c WHERE c.school_id = $1 AND (c.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2::date AND $3::date GROUP BY c.category ORDER BY 2 DESC, 1`,
  buses: `SELECT v.registration AS bus, v.capacity AS seats, count(t.id)::int AS trips, count(DISTINCT t.service_date)::int AS days,
      round(avg(x.n), 1)::float8 AS "averageStudents", round(100 * avg(x.n) / v.capacity)::int AS "seatPercent",
      (SELECT count(*)::int FROM vehicle_issues i WHERE i.school_id = v.school_id AND i.vehicle_id = v.id AND (i.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2::date AND $3::date) AS problems
    FROM vehicles v LEFT JOIN trips t ON (t.school_id, t.vehicle_id) = (v.school_id, v.id) AND t.status = 'completed' AND t.service_date BETWEEN $2::date AND $3::date
    LEFT JOIN LATERAL (SELECT count(*) AS n FROM trip_students ts WHERE (ts.school_id, ts.trip_id) = (t.school_id, t.id)) x ON t.id IS NOT NULL
    WHERE v.school_id = $1 GROUP BY v.school_id, v.id, v.registration, v.capacity ORDER BY v.registration`,
  crew: `SELECT coalesce(m.display_name, t.crew_id) AS crew, count(*)::int AS trips, count(*) FILTER (WHERE t.status = 'completed')::int AS completed,
      round(100.0 * count(*) FILTER (WHERE ${LATE} <= 5) / nullif(count(${LATE}), 0))::int AS "onTimePercent", round(avg(${LATE}), 1)::float8 AS "averageLate",
      sum((SELECT count(*) FROM trip_alerts a WHERE (a.school_id, a.trip_id) = (t.school_id, t.id) AND a.kind = 'overspeed'))::int AS "tooFast",
      (SELECT count(*)::int FROM crew_checkins c WHERE c.school_id = $1 AND c.user_id = t.crew_id AND c.service_date BETWEEN $2::date AND $3::date) AS "checkIns"
    FROM trips t ${JOINS} WHERE ${DAYS} AND t.status <> 'cancelled' GROUP BY t.crew_id, m.display_name ORDER BY 1`,
};

// The school's own records, whole, for a spreadsheet or a move to another system. No dates.
const EXPORTS: Record<string, string> = {
  students: `SELECT s.roster_number AS roll, s.name AS student, s.class, (SELECT string_agg(g.phone, ', ' ORDER BY g.created_at, g.phone) FROM guardian_contacts g WHERE (g.school_id, g.student_id) = (s.school_id, s.id)) AS phones,
      (SELECT string_agg(r.name || ': ' || rs.name, ', ' ORDER BY r.name) FROM student_stops ss JOIN routes r ON (r.school_id, r.id) = (ss.school_id, ss.route_id) AND r.archived_at IS NULL
        JOIN route_stops rs ON (rs.school_id, rs.route_id, rs.id) = (ss.school_id, ss.route_id, ss.stop_id) WHERE (ss.school_id, ss.student_id) = (s.school_id, s.id)) AS stop
    FROM students s WHERE s.school_id = $1 ORDER BY s.roster_number`,
  staff: `SELECT s.name AS crew, 'staff.' || s.kind AS kind, s.phone AS phones, s.emergency_name AS "emergencyName", s.emergency_phone AS "emergencyPhone", v.registration AS bus, CASE WHEN s.active THEN 'yes' ELSE 'no' END AS active
    FROM staff s LEFT JOIN vehicles v ON (v.school_id, v.id) = (s.school_id, s.vehicle_id) WHERE s.school_id = $1 ORDER BY s.name, s.id`,
  fleet: `SELECT v.registration AS bus, v.capacity AS seats, r.name AS route, CASE WHEN v.active THEN 'yes' ELSE 'no' END AS active
    FROM vehicles v LEFT JOIN routes r ON (r.school_id, r.id) = (v.school_id, v.route_id) WHERE v.school_id = $1 ORDER BY v.registration`,
  stops: `SELECT r.name AS route, rs.position + 1 AS number, rs.name AS stop, to_char(rs.planned_time, 'HH24:MI') AS time, rs.latitude, rs.longitude
    FROM routes r JOIN route_stops rs ON (rs.school_id, rs.route_id) = (r.school_id, r.id) WHERE r.school_id = $1 AND r.archived_at IS NULL ORDER BY r.name, r.id, rs.position`,
};

// One child's last 30 days for their parent: each trip, and when the crew marked them on and off.
export async function history(pool: Pool, schoolId: string, studentId: string) {
  return (await pool.query(`SELECT t.id AS "tripId", to_char(t.service_date, 'YYYY-MM-DD') AS date, r.name AS "routeName", v.registration, t.status, to_char(t.planned_start, 'HH24:MI') AS planned,
      a.boarded::float8 AS "boardedAt", a.dropped::float8 AS "droppedAt", coalesce(a.last = 'absent', false) AS absent
    FROM ${MARKS} WHERE t.school_id = $1 AND ts.student_id = $2 AND t.service_date BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')::date - 30 AND (now() AT TIME ZONE 'Asia/Kolkata')::date
    ORDER BY t.service_date DESC, t.planned_start DESC NULLS LAST, t.id LIMIT 200`, [schoolId, studentId])).rows;
}

export async function report(pool: Pool, schoolId: string, kind: string, from: string | null, to: string | null) {
  if (Object.hasOwn(EXPORTS, kind)) return table(pool, EXPORTS[kind], [schoolId]);
  const sql = Object.hasOwn(REPORTS, kind) ? REPORTS[kind] : undefined;
  if (!sql) throw new TripProblem(404, 'Not found');
  if (!isServiceDate(from) || !isServiceDate(to) || from > to) throw new TripProblem(400, 'Choose a first and a last day');
  if (Date.parse(to) - Date.parse(from) >= MAX_DAYS * 86_400_000) throw new TripProblem(400, `Choose at most ${MAX_DAYS} days`);
  return table(pool, sql, [schoolId, from, to]);
}

async function table(pool: Pool, sql: string, args: string[]) {
  const { rows, fields } = await pool.query(`${sql} LIMIT ${MAX_ROWS + 1}`, args);
  return { columns: fields.map(f => f.name), rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS };
}
