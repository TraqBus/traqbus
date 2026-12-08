// Background evaluator (ADR 0010): for each active trip with a route, compute stop ETAs from the
// trip's declared location source, store them for the guardian snapshot, and enqueue one
// bus_near alert per (trip, stop). The pure maths lives in eta.ts; this file is only I/O.
import type { Pool, PoolClient } from 'pg';
import { alertCandidates, DEFAULT_LEAD_MIN, isDue, recentSpeed, stopEtas, type Sample, type Stop } from './eta.ts';

// Positions read per trip: enough for the 3-minute speed window at 10 s cadence.
const SAMPLE_LIMIT = 30;
// No alert from a position captured longer ago than this (an offline queue flushed late is
// received fresh but describes the past). Generous enough for small phone clock skew.
const ALERT_MAX_CAPTURE_AGE_MS = 120_000;
// One evaluator across instances; others skip the tick.
const LOCK_KEY = 7_340_010;

type TripRow = {
  school_id: string; id: string; route_id: string; location_source: 'phone' | 'device'; vehicle_id: string | null;
  along_m: number | null; elapsed_ms: string | null; last_sample_ms: string | null;
};
type SampleRow = { latitude: number; longitude: number; captured_at: string; age_ms: string };

export type EvaluationResult = { trips: number; alerts: number; skipped: number; failed: number };

async function samplesFor(client: PoolClient, trip: TripRow): Promise<{ samples: Sample[]; ageMs: number | null }> {
  // Same store and age rules as the guardian snapshot: phone age from server receive time;
  // device age is the older of receive age and capture age.
  const { rows } = trip.location_source === 'phone'
    ? await client.query<SampleRow>(
      `SELECT latitude, longitude, captured_at,
              (greatest(0, extract(epoch FROM (now() - received_at)) * 1000))::bigint AS age_ms
       FROM location_fixes WHERE school_id = $1 AND trip_id = $2 ORDER BY sequence DESC LIMIT ${SAMPLE_LIMIT}`,
      [trip.school_id, trip.id])
    : await client.query<SampleRow>(
      `SELECT latitude, longitude, captured_at,
              greatest(0, (extract(epoch FROM (now() - received_at)) * 1000)::bigint,
                       (extract(epoch FROM now()) * 1000)::bigint - captured_at) AS age_ms
       FROM vehicle_positions
       WHERE school_id = $1 AND vehicle_id = $2
         AND captured_at <= (extract(epoch FROM now()) * 1000)::bigint + 60000
         AND device_id IN (SELECT id FROM tracking_devices WHERE revoked_at IS NULL)
       ORDER BY captured_at DESC LIMIT ${SAMPLE_LIMIT}`,
      [trip.school_id, trip.vehicle_id]);
  const samples = rows.map(r => ({ lat: r.latitude, lng: r.longitude, at: Number(r.captured_at) }));
  return { samples, ageMs: rows.length ? Number(rows[0].age_ms) : null };
}

export async function evaluateTrips(pool: Pool, onTripError: (error: unknown) => void = () => {}): Promise<EvaluationResult> {
  const client = await pool.connect();
  const result: EvaluationResult = { trips: 0, alerts: 0, skipped: 0, failed: 0 };
  let healthy = true;
  try {
    const { rows: [{ locked }] } = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_KEY]);
    if (!locked) return result;
    try {
      const { rows: trips } = await client.query<TripRow>(
        `SELECT t.school_id, t.id, t.route_id, t.location_source, t.vehicle_id, p.along_m, p.last_sample_ms,
                -- Elapsed time from the database clock alone, so app-server skew cannot loosen the cap.
                (extract(epoch FROM (now() - p.evaluated_at)) * 1000)::bigint AS elapsed_ms
         FROM trips t LEFT JOIN trip_progress p ON (p.school_id, p.trip_id) = (t.school_id, t.id)
         WHERE t.status = 'active' AND t.route_id IS NOT NULL`);
      const stopCache = new Map<string, (Stop & { name: string })[]>();
      for (const trip of trips) {
        // One bad trip is logged and skipped; it must not stall every other trip.
        try {
          result.alerts += await evaluateOne(trip);
        } catch (error) {
          result.failed++;
          await client.query('ROLLBACK').catch(() => {});
          onTripError(error);
        }
      }
      return result;

      async function evaluateOne(trip: TripRow): Promise<number> {
        let alerts = 0;
        const key = trip.school_id + '/' + trip.route_id;
        if (!stopCache.has(key)) {
          const { rows } = await client.query<{ id: string; name: string; latitude: number; longitude: number }>(
            'SELECT id, name, latitude, longitude FROM route_stops WHERE school_id = $1 AND route_id = $2 ORDER BY position',
            [trip.school_id, trip.route_id]);
          stopCache.set(key, rows.map(r => ({ id: r.id, name: r.name, lat: r.latitude, lng: r.longitude })));
        }
        const stops = stopCache.get(key)!;
        const { samples, ageMs } = await samplesFor(client, trip);
        result.trips++;
        if (stops.length === 0 || samples.length === 0 || ageMs === null) return 0;
        const latest = samples[0];
        if (trip.last_sample_ms !== null && Number(trip.last_sample_ms) === latest.at) { result.skipped++; return 0; }
        const elapsed = trip.elapsed_ms === null ? Infinity : Number(trip.elapsed_ms);
        const { etas, along } = stopEtas(stops, latest, recentSpeed(samples), trip.along_m ?? undefined, elapsed);
        // In the samples' own clock: the newest capture time plus the newest sample's server-measured
        // age, so the freshness check sees exactly that age.
        const newest = Math.max(...samples.map(s => s.at));
        const captureAge = Date.now() - newest;
        const candidates = captureAge <= ALERT_MAX_CAPTURE_AGE_MS ? alertCandidates(stops, samples, etas, newest + ageMs) : [];
        // Lead times chosen by active guardians of riders at each candidate stop on this trip.
        const leads = new Map<string, number[]>();
        if (candidates.length > 0) {
          const { rows } = await client.query<{ stop_id: string; lead: number }>(
            `SELECT DISTINCT ss.stop_id, coalesce(p.lead_minutes, $4) AS lead
             FROM trip_students ts
             JOIN student_stops ss ON ss.school_id = ts.school_id AND ss.student_id = ts.student_id AND ss.route_id = $3
             JOIN guardian_links g ON g.school_id = ts.school_id AND g.student_id = ts.student_id
             JOIN school_members m ON m.school_id = g.school_id AND m.user_id = g.guardian_id AND m.role = 'guardian' AND m.revoked_at IS NULL
             LEFT JOIN guardian_alert_preferences p ON p.school_id = g.school_id AND p.guardian_id = g.guardian_id
             WHERE ts.school_id = $1 AND ts.trip_id = $2 AND ss.stop_id = ANY($5::text[])`,
            [trip.school_id, trip.id, trip.route_id, DEFAULT_LEAD_MIN, candidates.map(c => c.stopId)]);
          for (const r of rows) leads.set(r.stop_id, [...(leads.get(r.stop_id) ?? []), r.lead]);
        }
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO trip_progress (school_id, trip_id, along_m, evaluated_at, etas, last_sample_ms) VALUES ($1, $2, $3, now(), $4, $5)
           ON CONFLICT (school_id, trip_id) DO UPDATE
             SET along_m = EXCLUDED.along_m, evaluated_at = now(), etas = EXCLUDED.etas, last_sample_ms = EXCLUDED.last_sample_ms`,
          [trip.school_id, trip.id, along ?? null,
            JSON.stringify(Object.fromEntries(etas.map(e => [e.stopId, { etaSeconds: Math.round(e.etaSeconds), distanceM: Math.round(e.distanceM), basis: e.basis }]))),
            latest.at]);
        for (const c of candidates) {
          for (const lead of leads.get(c.stopId) ?? []) {
            if (!isDue(c, lead)) continue;
            // One alert per (trip, stop, lead time); the audience is narrowed to that lead in fan-out.
            const etaMinutes = c.etaSeconds === null ? null : Math.max(1, Math.round(c.etaSeconds / 60));
            const { rowCount } = await client.query(
              `INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key, payload)
               VALUES ($1, $2, 'bus_near', $3, jsonb_build_object('stopId', $4::text, 'stopName', $5::text, 'leadMinutes', $6::int, 'etaMinutes', $7::int))
               ON CONFLICT (school_id, dedupe_key) DO NOTHING`,
              [trip.school_id, trip.id, `bus_near:${trip.id}:${c.stopId}:${lead}`, c.stopId,
                stops.find(s => s.id === c.stopId)?.name ?? null, lead, etaMinutes]);
            alerts += rowCount ?? 0;
          }
        }
        await client.query('COMMIT');
        return alerts;
      }
    } finally {
      // A connection that might still hold the lock is destroyed, not returned to the pool,
      // or every later tick would silently skip.
      try {
        const { rows: [{ unlocked }] } = await client.query<{ unlocked: boolean }>('SELECT pg_advisory_unlock($1) AS unlocked', [LOCK_KEY]);
        healthy = unlocked;
      } catch {
        healthy = false;
      }
    }
  } finally {
    client.release(!healthy);
  }
}

export function startEvaluator(pool: Pool, onResult: (r: EvaluationResult) => void, onError: (error: unknown) => void,
  intervalMs = 10_000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    evaluateTrips(pool, onError)
      .then(r => { if (r.alerts || r.failed) onResult(r); })
      .catch(onError)
      .finally(() => { running = false; });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
