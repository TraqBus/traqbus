// Monthly per-vehicle compliance report for a school (#128, ADR 0015). Built from what Traqbus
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

// Distance: straight-line segments between consecutive points of one source on one India day.
// Per vehicle and day the hardware tracker with the most segments wins, else the crew phone; adding
// both would count the same road twice. A segment faster than 150 km/h is a GPS jump and dropped.
// Over-speed events: a run of consecutive tracker readings above the limit counts once.
const SQL = `
  WITH hardware AS (
    SELECT vehicle_id, device_id, captured_at, latitude, longitude, speed_kmh
    FROM vehicle_positions WHERE school_id = $1 AND captured_at >= $2 AND captured_at < $3
  ), points AS (
    SELECT vehicle_id, 'device' AS source, device_id AS stream, captured_at AS ordering, captured_at, latitude, longitude FROM hardware
    UNION ALL
    SELECT t.vehicle_id, 'phone', t.id::text, f.sequence, f.captured_at, f.latitude, f.longitude
    FROM location_fixes f JOIN trips t ON t.school_id = f.school_id AND t.id = f.trip_id
    WHERE f.school_id = $1 AND t.location_source = 'phone' AND t.vehicle_id IS NOT NULL
      AND f.captured_at >= $2 AND f.captured_at < $3
  ), segments AS (
    SELECT *, lag(latitude) OVER w AS lat0, lag(longitude) OVER w AS lon0, lag(captured_at) OVER w AS at0
    FROM (SELECT *, (to_timestamp(captured_at / 1000.0) AT TIME ZONE 'Asia/Kolkata')::date AS day FROM points) p
    WINDOW w AS (PARTITION BY vehicle_id, source, stream, day ORDER BY ordering)
  ), lengths AS (
    SELECT vehicle_id, day, source, stream, captured_at - at0 AS ms,
      12742 * asin(sqrt(least(1.0, power(sin(radians(latitude - lat0) / 2), 2)
        + cos(radians(lat0)) * cos(radians(latitude)) * power(sin(radians(longitude - lon0) / 2), 2)))) AS km
    FROM segments WHERE lat0 IS NOT NULL
  ), streams AS (
    SELECT vehicle_id, day, source, stream, count(*) AS segments, sum(km) AS km FROM lengths
    WHERE ms > 0 AND km / (ms / 3600000.0) <= 150 GROUP BY vehicle_id, day, source, stream
  ), daily AS (
    SELECT DISTINCT ON (vehicle_id, day) vehicle_id, km FROM streams ORDER BY vehicle_id, day, source, segments DESC, stream
  ), distance AS (
    SELECT vehicle_id, round(sum(km)::numeric, 1)::float8 AS km FROM daily GROUP BY vehicle_id
  ), readings AS (
    SELECT h.vehicle_id, h.speed_kmh, h.speed_kmh > s.speed_limit_kmh AS over,
      lag(h.speed_kmh > s.speed_limit_kmh) OVER (PARTITION BY h.device_id ORDER BY h.captured_at) AS was_over
    FROM hardware h JOIN schools s ON s.id = $1 WHERE h.speed_kmh IS NOT NULL
  ), speed AS (
    SELECT vehicle_id, count(*) FILTER (WHERE over AND was_over IS NOT TRUE)::int AS events,
      round(max(speed_kmh)::numeric, 0)::float8 AS max_speed FROM readings GROUP BY vehicle_id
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
      const [rows, extra, audit] = await Promise.all([
        pool.query<Row>(SQL, [actor.schoolId, startMs, endMs, firstDay, lastDay, new Date(startMs).toISOString(), new Date(endMs).toISOString()]),
        pool.query<{ speedLimitKmh: number; tripsWithoutBus: number; generatedAt: string }>(
          `SELECT s.speed_limit_kmh AS "speedLimitKmh", now() AS "generatedAt",
             (SELECT count(*)::int FROM trips t WHERE t.school_id = s.id AND t.vehicle_id IS NULL
                AND t.status IN ('active', 'completed') AND t.service_date BETWEEN $2::date AND $3::date) AS "tripsWithoutBus"
           FROM schools s WHERE s.id = $1`, [actor.schoolId, firstDay, lastDay]),
        pool.query<{ seq: number; hash: string }>(
          'SELECT seq::float8 AS seq, hash FROM trip_audit_log WHERE school_id = $1 AND recorded_at < $2 ORDER BY seq DESC LIMIT 1',
          [actor.schoolId, new Date(endMs).toISOString()]),
      ]);
      const school = extra.rows[0];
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
      return { schoolId: actor.schoolId, month, monthEnd: lastDay, speedLimitKmh: school?.speedLimitKmh ?? 40,
        generatedAt: new Date(school?.generatedAt ?? Date.now()).toISOString(), tripsWithoutBus: school?.tripsWithoutBus ?? 0, vehicles, auditHead: audit.rows[0] ?? null };
    },
  };
}
export type ReportStore = ReturnType<typeof reportStore>;
