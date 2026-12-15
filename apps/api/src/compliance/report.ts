// Monthly per-vehicle compliance report for a school (#128, ADR 0016). Built from what Traqbus
// already holds: trips, positions, panic incidents and the compliance profile as it stood at the
// end of the month. Months are India calendar months (Asia/Kolkata).
import type { Pool } from 'pg';
import { TripProblem } from '../trips/postgres.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { DOCUMENT_KINDS, requireDispatcher, type ComplianceDocument, type DocumentKind, type Staff } from './profiles.ts';

export type DocumentStatus = 'missing' | 'recorded' | 'expired' | 'expiring' | 'valid';
export type PanicOutcomes = Record<'open' | 'genuine' | 'accidental' | 'test', number>;
export type ReportVehicle = {
  vehicleId: string; registration: string; tripsRun: number; distanceKm: number | null;
  overSpeedEvents: number | null; maxSpeedKmh: number | null; panic: PanicOutcomes;
  documents: Record<DocumentKind, DocumentStatus>; driverLicence: DocumentStatus; driver: string | null; attendant: string | null;
};
export type MonthlyReport = {
  schoolId: string; month: string; monthEnd: string; speedLimitKmh: number; generatedAt: string;
  tripsWithoutBus: number; vehicles: ReportVehicle[];
  // The school's trip audit chain as it stood at month end (#100): printing it anchors the chain.
  auditHead: { seq: number; hash: string } | null;
};

// Status on the last day of the month. Expiring: within 30 days of it.
export function statusAt(expiry: string | null | undefined, day: string, present: boolean): DocumentStatus {
  if (!present) return 'missing';
  if (!expiry) return 'recorded';
  if (expiry < day) return 'expired';
  return (Date.parse(expiry) - Date.parse(day)) / 86_400_000 <= 30 ? 'expiring' : 'valid';
}

export function monthBounds(month: string) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m || m[1] < '2000') throw new TripProblem(400, 'month must be YYYY-MM');
  const [year, mon] = [Number(m[1]), Number(m[2])];
  const firstDay = `${month}-01`;
  const lastDay = new Date(Date.UTC(year, mon, 0)).toISOString().slice(0, 10);
  // Midnight in India (UTC+05:30) at the start of the month and of the next month.
  const startMs = Date.UTC(year, mon - 1, 1) - 330 * 60_000;
  const endMs = Date.UTC(year, mon, 1) - 330 * 60_000;
  return { firstDay, lastDay, startMs, endMs };
}

// Prefer a fitted tracker for each trip window and India day; fall back to the crew phone.
// Consecutive high speeds must span ten seconds in the same tracker stream to count once; a gap of
// more than two minutes between readings ends a stretch. Each reading is judged against the speed
// limit in force when it was taken. A trip never ended counts only to the end of its India day.
const SQL = `
  WITH windows AS (
    SELECT *, ceil(extract(epoch FROM started_at) * 1000)::bigint AS start_ms,
      ceil(extract(epoch FROM coalesce(ended_at, least(statement_timestamp(),
        (date_trunc('day', started_at AT TIME ZONE 'Asia/Kolkata') + interval '1 day') AT TIME ZONE 'Asia/Kolkata'))) * 1000)::bigint AS end_ms
    FROM report_trip_windows WHERE school_id = $1 AND started_at < $7
      AND (ended_at IS NULL OR ended_at > $6)
  ), hardware AS (
    SELECT DISTINCT ON (p.device_id, p.captured_at) w.trip_id, w.started_at, p.vehicle_id, p.device_id,
      p.captured_at, p.latitude, p.longitude, p.speed_kmh
    FROM windows w JOIN vehicle_positions p ON p.school_id = w.school_id AND p.vehicle_id = w.vehicle_id
      AND p.captured_at >= greatest($2, w.start_ms) AND p.captured_at < least($3, w.end_ms)
    ORDER BY p.device_id, p.captured_at, w.started_at DESC, w.trip_id
  ), points AS (
    SELECT trip_id, started_at, vehicle_id, 'device' AS source, device_id AS stream, captured_at AS ordering,
      captured_at, latitude, longitude, speed_kmh FROM hardware
    UNION ALL
    SELECT w.trip_id, w.started_at, w.vehicle_id, 'phone', w.trip_id::text, f.sequence,
      f.captured_at, f.latitude, f.longitude, NULL
    FROM windows w JOIN location_fixes f ON f.school_id = w.school_id AND f.trip_id = w.trip_id
    WHERE w.location_source = 'phone' AND f.captured_at >= greatest($2, w.start_ms) AND f.captured_at < least($3, w.end_ms)
  ), samples AS (
    SELECT *, (to_timestamp(captured_at / 1000.0) AT TIME ZONE 'Asia/Kolkata')::date AS day FROM points
  ), segments AS (
    SELECT *, lag(latitude) OVER w AS lat0, lag(longitude) OVER w AS lon0, lag(captured_at) OVER w AS at0
    FROM samples WINDOW w AS (PARTITION BY trip_id, started_at, vehicle_id, day, source, stream ORDER BY ordering)
  ), lengths AS (
    SELECT trip_id, started_at, vehicle_id, day, source, stream, captured_at - at0 AS ms,
      12742 * asin(sqrt(least(1.0, power(sin(radians(latitude - lat0) / 2), 2)
        + cos(radians(lat0)) * cos(radians(latitude)) * power(sin(radians(longitude - lon0) / 2), 2)))) AS km
    FROM segments WHERE lat0 IS NOT NULL
  ), streams AS (
    SELECT trip_id, started_at, vehicle_id, day, source, stream, count(*) AS segments, sum(km) AS km FROM lengths
    WHERE ms > 0 AND km / (ms / 3600000.0) <= 150 GROUP BY trip_id, started_at, vehicle_id, day, source, stream
  ), daily AS (
    SELECT DISTINCT ON (trip_id, started_at, vehicle_id, day) vehicle_id, km FROM streams
    ORDER BY trip_id, started_at, vehicle_id, day, source, segments DESC, stream
  ), distance AS (
    SELECT vehicle_id, round(sum(km)::numeric, 1)::float8 AS km FROM daily GROUP BY vehicle_id
  ), limits AS (
    SELECT kmh, from_ms, coalesce(lead(from_ms) OVER (ORDER BY from_ms, revision), 9e18) AS to_ms FROM (
      SELECT speed_limit_kmh AS kmh, extract(epoch FROM recorded_at) * 1000 AS from_ms, revision
      FROM school_speed_limits WHERE school_id = $1
      UNION ALL SELECT 40, -9e18, -1) l
  ), judged AS (
    SELECT s.*, l.kmh AS lim, s.captured_at - lag(s.captured_at) OVER
      (PARTITION BY s.trip_id, s.started_at, s.vehicle_id, s.day, s.stream ORDER BY s.captured_at) AS gap
    FROM samples s JOIN limits l ON s.captured_at >= l.from_ms AND s.captured_at < l.to_ms
    WHERE s.source = 'device'
  ), readings AS (
    SELECT *, count(*) FILTER (WHERE speed_kmh IS NULL OR speed_kmh <= lim OR gap > 120000) OVER
      (PARTITION BY trip_id, started_at, vehicle_id, day, stream ORDER BY captured_at) AS run
    FROM judged
  ), stretches AS (
    SELECT trip_id, started_at, vehicle_id, day, stream, run, count(speed_kmh) AS samples, max(speed_kmh) AS peak,
      max(captured_at) FILTER (WHERE speed_kmh > lim) - min(captured_at) FILTER (WHERE speed_kmh > lim) AS high_ms
    FROM readings GROUP BY trip_id, started_at, vehicle_id, day, stream, run
  ), tracker_days AS (
    SELECT DISTINCT ON (trip_id, started_at, vehicle_id, day) vehicle_id, max(peak) AS peak,
      count(*) FILTER (WHERE high_ms >= 10000) AS events
    FROM stretches GROUP BY trip_id, started_at, vehicle_id, day, stream HAVING sum(samples) > 0
    ORDER BY trip_id, started_at, vehicle_id, day, sum(samples) DESC, stream
  ), speed AS (
    SELECT vehicle_id, sum(events)::int AS events, round(max(peak)::numeric, 0)::float8 AS max_speed
    FROM tracker_days GROUP BY vehicle_id
  ), runs AS (
    SELECT vehicle_id, count(*)::int AS runs FROM trips
    WHERE school_id = $1 AND status IN ('active', 'completed') AND service_date BETWEEN $4::date AND $5::date GROUP BY vehicle_id
  ), outcomes AS (
    SELECT vehicle_id, jsonb_build_object(
      'open', count(*) FILTER (WHERE resolved_at IS NULL OR resolved_at >= $7),
      'genuine', count(*) FILTER (WHERE resolved_at < $7 AND resolution = 'genuine'),
      'accidental', count(*) FILTER (WHERE resolved_at < $7 AND resolution = 'accidental'),
      'test', count(*) FILTER (WHERE resolved_at < $7 AND resolution = 'test')) AS panic
    FROM panic_incidents WHERE school_id = $1 AND opened_at >= $6 AND opened_at < $7 GROUP BY vehicle_id
  )
  SELECT v.id AS "vehicleId", v.registration, coalesce(r.runs, 0) AS "tripsRun", d.km AS "distanceKm",
    e.events AS "overSpeedEvents", e.max_speed AS "maxSpeedKmh",
    coalesce(o.panic, '{"open":0,"genuine":0,"accidental":0,"test":0}') AS panic,
    coalesce(c.documents, '[]') AS evidence, c.driver, c.attendant
  FROM vehicles v
  LEFT JOIN runs r ON r.vehicle_id = v.id LEFT JOIN distance d ON d.vehicle_id = v.id
  LEFT JOIN speed e ON e.vehicle_id = v.id LEFT JOIN outcomes o ON o.vehicle_id = v.id
  LEFT JOIN LATERAL (SELECT documents, driver, attendant FROM vehicle_compliance_versions c
    WHERE c.school_id = v.school_id AND c.vehicle_id = v.id AND c.recorded_at < $7 ORDER BY revision DESC LIMIT 1) c ON true
  WHERE v.school_id = $1 ORDER BY v.registration COLLATE "C", v.id`;

type Row = Omit<ReportVehicle, 'documents' | 'driverLicence' | 'driver' | 'attendant'> & {
  evidence: ComplianceDocument[]; driver: Staff | null; attendant: Staff | null;
};

export function reportStore(pool: Pool) {
  return {
    async monthly(actor: SchoolActor, month: string): Promise<MonthlyReport> {
      requireDispatcher(actor);
      const { firstDay, lastDay, startMs, endMs } = monthBounds(month);
      const end = new Date(endMs).toISOString();
      const { rows: [school] } = await pool.query<{ speedLimitKmh: number; tripsWithoutBus: number; generatedAt: string }>(
        `SELECT coalesce((SELECT speed_limit_kmh FROM school_speed_limits WHERE school_id = $1 AND recorded_at < $4
             ORDER BY recorded_at DESC, revision DESC LIMIT 1), 40) AS "speedLimitKmh", now() AS "generatedAt",
           (SELECT count(*)::int FROM trips WHERE school_id = $1 AND vehicle_id IS NULL
              AND status IN ('active', 'completed') AND service_date BETWEEN $2::date AND $3::date) AS "tripsWithoutBus"`,
        [actor.schoolId, firstDay, lastDay, end]);
      const [rows, audit] = await Promise.all([
        pool.query<Row>(SQL, [actor.schoolId, startMs, endMs, firstDay, lastDay, new Date(startMs).toISOString(), end]),
        pool.query<{ seq: number; hash: string }>(
          'SELECT seq::float8 AS seq, hash FROM trip_audit_log WHERE school_id = $1 AND recorded_at < $2 ORDER BY seq DESC LIMIT 1',
          [actor.schoolId, new Date(endMs).toISOString()]),
      ]);
      const vehicles = rows.rows.map(({ evidence, driver, attendant, ...v }) => ({
        ...v,
        documents: Object.fromEntries(DOCUMENT_KINDS.map(kind => {
          const doc = evidence.find(d => d.kind === kind);
          return [kind, statusAt(doc?.expiryDate, lastDay, !!doc)];
        })) as Record<DocumentKind, DocumentStatus>,
        driverLicence: statusAt(driver?.licenceExpiry, lastDay, !!(driver?.licenceNumber || driver?.licenceExpiry)),
        driver: driver?.name ?? null,
        attendant: attendant?.name ?? null,
      }));
      return { schoolId: actor.schoolId, month, monthEnd: lastDay, speedLimitKmh: school.speedLimitKmh,
        generatedAt: new Date(school.generatedAt).toISOString(), tripsWithoutBus: school.tripsWithoutBus, vehicles, auditHead: audit.rows[0] ?? null };
    },
  };
}
export type ReportStore = ReturnType<typeof reportStore>;
