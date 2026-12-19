// Background evaluator (ADR 0010): for each active trip with a route, compute stop ETAs from the
// trip's declared location source, store them for the guardian snapshot, and enqueue one
// bus_near alert per (trip, stop). It also flags crew phones that went silent (ADR 0015). The pure
// maths lives in eta.ts; this file is only I/O.
import type { Pool, PoolClient } from 'pg';
import { alertCandidates, DEFAULT_LEAD_MIN, FOLLOW_UP_FROM_MIN, FOLLOW_UP_LEAD_MIN, isDue, locate, recentSpeed, stopEtas, tripAlerts, type AlertCandidate, type Sample, type Stop } from './eta.ts';

// Minutes for the push copy. Null ("almost at") when only the geofence made it due, so a wrong
// snap never reads "about 20 min" at 800 m.
function etaMinutesFor(c: AlertCandidate, lead: number): number | null {
  if (c.etaSeconds === null || c.etaSeconds > lead * 60) return null;
  return Math.max(1, Math.round(c.etaSeconds / 60));
}

const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
// Positions read per trip: the last 11.5 minutes, enough to see a 10-minute stop, thinned to one per
// 8 s because a phone browser or a fast tracker may report every second.
const SAMPLE_WINDOW_MS = 690_000, SAMPLE_GAP_MS = 8_000;
// No alert from a position captured longer ago than this (an offline queue flushed late is
// received fresh but describes the past). Generous enough for small phone clock skew.
const ALERT_MAX_CAPTURE_AGE_MS = 120_000;
// Extra connections for a large fleet, at most one in five of the pool (tests/load/README.md).
const TRIPS_PER_HELPER = 150;
// One evaluator across instances; others skip the tick.
const LOCK_KEY = 7_340_010;
// A phone trip with no active tracker on its bus that has had no fix for this long (and has run
// this long) is flagged for the office and its guardians are told once per loss.
export const SILENT_PHONE_MINUTES = 5;
// A phone that keeps dropping out alerts parents at most this often; the office flag still follows it.
export const SIGNAL_LOST_PUSH_GAP_MINUTES = 20;

// Flags each newly silent phone trip and queues one trip_signal_lost push for it. A recent fix
// clears the flag (recordFix), so a later loss gets a new key and may alert again. last_fix_at is
// in the WHERE so the check is redone if a fix commits while this waits on the trip row.
async function flagSilentPhones(client: PoolClient): Promise<number> {
  const { rowCount } = await client.query(
    `WITH lost AS (
       UPDATE trips t SET signal_lost_at = now()
       WHERE t.status = 'active' AND t.location_source = 'phone' AND t.signal_lost_at IS NULL
         AND coalesce(t.started_at, '-infinity') < now() - make_interval(mins => $1)
         AND NOT EXISTS (SELECT 1 FROM tracking_devices d WHERE d.school_id = t.school_id AND d.vehicle_id = t.vehicle_id
           AND d.revoked_at IS NULL AND d.activated_at IS NOT NULL)
         AND coalesce(t.last_fix_at, '-infinity') < now() - make_interval(mins => $1)
       RETURNING t.school_id, t.id, t.signal_lost_at)
     INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key)
     SELECT school_id, id, 'trip_signal_lost', 'trip_signal_lost:' || id || ':' || (extract(epoch FROM signal_lost_at) * 1000000)::bigint
     FROM lost
     WHERE NOT EXISTS (SELECT 1 FROM notification_outbox o WHERE o.school_id = lost.school_id AND o.trip_id = lost.id
       AND o.kind = 'trip_signal_lost' AND o.created_at > now() - make_interval(mins => $2))
     ON CONFLICT (school_id, dedupe_key) DO NOTHING`,
    [SILENT_PHONE_MINUTES, SIGNAL_LOST_PUSH_GAP_MINUTES]);
  return rowCount ?? 0;
}

type TripRow = {
  school_id: string; id: string; route_id: string; location_source: 'phone' | 'device'; vehicle_id: string | null;
  joined_route: boolean; speed_limit: number;
  started_ms: string | null; along_m: number | null; elapsed_ms: string | null; last_sample_ms: string | null;
};
type SampleRow = { latitude: number; longitude: number; captured_at: string; age_ms: string };

export type EvaluationResult = { trips: number; alerts: number; skipped: number; failed: number };

async function samplesFor(client: PoolClient, trip: TripRow): Promise<{ samples: Sample[]; ageMs: number | null }> {
  // Same store and age rules as the guardian snapshot: phone age from server receive time;
  // device age is the older of receive age and capture age.
  const { rows } = trip.location_source === 'phone'
    ? await client.query<SampleRow>(
      // The sequence bound keeps this on the primary key: 11.5 minutes at one reading a second is 690.
      `WITH newest AS (SELECT sequence, captured_at FROM location_fixes WHERE school_id = $1 AND trip_id = $2 ORDER BY sequence DESC LIMIT 1)
       SELECT DISTINCT ON ((n.captured_at - f.captured_at) / ${SAMPLE_GAP_MS}) f.latitude, f.longitude, f.captured_at,
              (greatest(0, extract(epoch FROM (now() - f.received_at)) * 1000))::bigint AS age_ms
       FROM newest n JOIN location_fixes f ON f.school_id = $1 AND f.trip_id = $2 AND f.sequence > n.sequence - 1000
         AND f.captured_at BETWEEN n.captured_at - ${SAMPLE_WINDOW_MS} AND n.captured_at
       ORDER BY (n.captured_at - f.captured_at) / ${SAMPLE_GAP_MS}, f.captured_at DESC, f.sequence DESC`,
      [trip.school_id, trip.id])
    : await client.query<SampleRow>(
      `WITH p AS (SELECT latitude, longitude, captured_at, received_at FROM vehicle_positions
         WHERE school_id = $1 AND vehicle_id = $2
           AND captured_at <= (extract(epoch FROM now()) * 1000)::bigint + 60000
           AND device_id IN (SELECT id FROM tracking_devices WHERE revoked_at IS NULL)
         ORDER BY captured_at DESC LIMIT 1000), n AS (SELECT max(captured_at) AS at FROM p)
       SELECT DISTINCT ON ((n.at - p.captured_at) / ${SAMPLE_GAP_MS}) p.latitude, p.longitude, p.captured_at,
              greatest(0, (extract(epoch FROM (now() - p.received_at)) * 1000)::bigint,
                       (extract(epoch FROM now()) * 1000)::bigint - p.captured_at) AS age_ms
       FROM p, n WHERE p.captured_at >= n.at - ${SAMPLE_WINDOW_MS}
       ORDER BY (n.at - p.captured_at) / ${SAMPLE_GAP_MS}, p.captured_at DESC`,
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
      // An alert ends with its trip, and when nothing has been heard for 5 minutes: it is no longer known.
      await client.query(`UPDATE trip_alerts a SET closed_at = now() FROM trips t LEFT JOIN trip_progress p ON (p.school_id, p.trip_id) = (t.school_id, t.id)
        WHERE a.closed_at IS NULL AND (t.school_id, t.id) = (a.school_id, a.trip_id)
          AND (t.status <> 'active' OR p.last_sample_ms < (extract(epoch FROM now()) * 1000)::bigint - 300000)`);
      const { rows: trips } = await client.query<TripRow>(
        `SELECT t.school_id, t.id, t.route_id, t.location_source, t.vehicle_id, (extract(epoch FROM t.started_at) * 1000)::bigint AS started_ms, p.along_m, p.last_sample_ms, coalesce(p.joined_route, false) AS joined_route,
                coalesce((SELECT l.speed_limit_kmh FROM school_speed_limits l WHERE l.school_id = t.school_id ORDER BY l.recorded_at DESC, l.revision DESC LIMIT 1), 40) AS speed_limit,
                -- Elapsed time from the database clock alone, so app-server skew cannot loosen the cap.
                (extract(epoch FROM (now() - p.evaluated_at)) * 1000)::bigint AS elapsed_ms
         FROM trips t LEFT JOIN trip_progress p ON (p.school_id, p.trip_id) = (t.school_id, t.id)
         WHERE t.status = 'active' AND t.route_id IS NOT NULL`);
      const stopCache = new Map<string, (Stop & { name: string; served: boolean })[]>();
      // A large fleet is shared between a few connections, or one pass takes longer than the 10 s between
      // passes. The first is the one holding the lock; the rest of the pool stays free for requests.
      const queue = trips.values();
      const work = async (client: PoolClient) => {
        for (const trip of queue) {
          // One bad trip is logged and skipped; it must not stall every other trip.
          try {
            const alerts = await evaluateOne(client, trip);
            result.alerts += alerts;
          } catch (error) {
            result.failed++;
            onTripError(error);
            // A dead connection leaves the rest of the trips to the others.
            try { await client.query('ROLLBACK'); } catch { return; }
          }
        }
      };
      const helpers = Array.from({ length: Math.max(0, Math.min(Math.floor((pool.options.max ?? 10) / 5) - 1, Math.floor(trips.length / TRIPS_PER_HELPER))) }, async () => {
        const helper = await pool.connect();
        let broken = true;
        try { await work(helper); await helper.query('SELECT 1'); broken = false; } finally { helper.release(broken); }
      });
      await Promise.all([work(client), ...helpers.map(h => h.catch(onTripError))]);
      try {
        result.alerts += await flagSilentPhones(client);
      } catch (error) {
        result.failed++;
        onTripError(error);
      }
      return result;

      async function evaluateOne(client: PoolClient, trip: TripRow): Promise<number> {
        let alerts = 0;
        const key = trip.school_id + '/' + trip.route_id;
        if (!stopCache.has(key)) {
          const { rows } = await client.query<{ id: string; name: string; latitude: number; longitude: number; served: boolean }>(
            // A stop a temporary change leaves out today (ADR 0019) still shapes the route: without it every
            // distance along the route would shift under a running trip. It only gets no time and no alert.
            `SELECT id, name, latitude, longitude, stop_on(school_id, route_id, id, ${TODAY}) IS NOT DISTINCT FROM id AS served
             FROM route_stops WHERE school_id = $1 AND route_id = $2 ORDER BY position`,
            [trip.school_id, trip.route_id]);
          stopCache.set(key, rows.map(r => ({ id: r.id, name: r.name, lat: r.latitude, lng: r.longitude, served: r.served })));
        }
        const stops = stopCache.get(key)!;
        const { samples, ageMs } = await samplesFor(client, trip);
        result.trips++;
        if (stops.length === 0 || samples.length === 0 || ageMs === null) return 0;
        const latest = samples[0];
        if (trip.last_sample_ms !== null && Number(trip.last_sample_ms) === latest.at) { result.skipped++; return 0; }
        const elapsed = trip.elapsed_ms === null ? Infinity : Number(trip.elapsed_ms);
        const unserved = new Set(stops.filter(s => !s.served).map(s => s.id));
        const { etas: all, along } = stopEtas(stops, latest, recentSpeed(samples), trip.along_m ?? undefined, elapsed);
        const etas = all.filter(e => !unserved.has(e.stopId));
        // In the samples' own clock: the newest capture time plus the newest sample's server-measured
        // age, so the freshness check sees exactly that age.
        const newest = Math.max(...samples.map(s => s.at));
        const captureAge = Date.now() - newest;
        const candidates = captureAge <= ALERT_MAX_CAPTURE_AGE_MS ? alertCandidates(stops.filter(s => s.served), samples, etas, newest + ageMs) : [];
        // Recipients are decided here, once: each active guardian of a rider at a candidate stop,
        // with their lead time read now. Fan-out sends to exactly the guardian named in the row, so a
        // preference change mid-trip can neither duplicate nor drop an alert.
        const recipients: { stop_id: string; guardian_id: string; lead: number }[] = [];
        if (candidates.length > 0) {
          const { rows } = await client.query<{ stop_id: string; guardian_id: string; lead: number }>(
            `SELECT DISTINCT use.stop_id, g.guardian_id, coalesce(p.lead_minutes, $4) AS lead
             FROM trip_students ts
             JOIN student_stops ss ON ss.school_id = ts.school_id AND ss.student_id = ts.student_id AND ss.route_id = $3
             CROSS JOIN LATERAL (SELECT stop_on(ss.school_id, ss.route_id, ss.stop_id, ${TODAY}) AS stop_id) use
             JOIN guardian_links g ON g.school_id = ts.school_id AND g.student_id = ts.student_id
             JOIN school_members m ON m.school_id = g.school_id AND m.user_id = g.guardian_id AND m.role = 'guardian' AND m.revoked_at IS NULL
             LEFT JOIN guardian_alert_preferences p ON p.school_id = g.school_id AND p.guardian_id = g.guardian_id
             WHERE ts.school_id = $1 AND ts.trip_id = $2 AND use.stop_id = ANY($5::text[]) AND coalesce(p.lead_minutes, $4) <> 0`,
            [trip.school_id, trip.id, trip.route_id, DEFAULT_LEAD_MIN, candidates.map(c => c.stopId)]);
          recipients.push(...rows);
        }
        const joined = trip.joined_route || locate(stops, latest).onRoute;
        // The trip's own readings only: a tracker also reports while the bus is parked before it.
        // Only a reading from now can warn: a queue sent after a dead zone describes the past.
        const warnings = captureAge <= ALERT_MAX_CAPTURE_AGE_MS ? tripAlerts(stops, samples.filter(s => s.at >= Number(trip.started_ms ?? 0)), joined, trip.speed_limit) : null;
        await client.query('BEGIN');
        if (warnings) {
          await client.query(
            `UPDATE trip_alerts SET closed_at = now() WHERE school_id = $1 AND trip_id = $2 AND closed_at IS NULL AND NOT (kind = ANY($3::text[]))`,
            [trip.school_id, trip.id, warnings.map(w => w.kind)]);
          for (const w of warnings) {
            await client.query(
              `INSERT INTO trip_alerts (school_id, trip_id, kind, value, latitude, longitude) VALUES ($1, $2, $3, $4, $5, $6)
               ON CONFLICT (school_id, trip_id, kind) WHERE closed_at IS NULL DO UPDATE SET value = greatest(trip_alerts.value, EXCLUDED.value,
                 -- The readings cover 11 minutes, so a longer stop is counted from when it was noticed.
                 CASE WHEN EXCLUDED.kind = 'long_stop' THEN 10 + floor(extract(epoch FROM (now() - trip_alerts.opened_at)) / 60)::int END)`,
              [trip.school_id, trip.id, w.kind, w.value, latest.lat, latest.lng]);
          }
        }
        await client.query(
          `INSERT INTO trip_progress (school_id, trip_id, along_m, evaluated_at, etas, last_sample_ms, joined_route) VALUES ($1, $2, $3, now(), $4, $5, $6)
           ON CONFLICT (school_id, trip_id) DO UPDATE
             SET along_m = EXCLUDED.along_m, evaluated_at = now(), etas = EXCLUDED.etas, last_sample_ms = EXCLUDED.last_sample_ms, joined_route = EXCLUDED.joined_route`,
          [trip.school_id, trip.id, along ?? null,
            JSON.stringify(Object.fromEntries(etas.map(e => [e.stopId, { etaSeconds: Math.round(e.etaSeconds), distanceM: Math.round(e.distanceM), basis: e.basis }]))),
            latest.at, joined]);
        // Per guardian: one 'lead' alert at their chosen time, and for long leads one 'final'
        // alert at FOLLOW_UP_LEAD_MIN, since a 20 to 30 minute estimate drifts.
        const alertKey = (r: { stop_id: string; guardian_id: string }, phase: string) => `bus_near:${trip.id}:${r.stop_id}:${r.guardian_id}:${phase}`;
        // Keys already decided for this trip, so a tick does not re-insert (and burn ids) every 10 s.
        const existing = new Set(recipients.length === 0 ? [] : (await client.query<{ dedupe_key: string }>(
          "SELECT dedupe_key FROM notification_outbox WHERE school_id = $1 AND trip_id = $2 AND kind = 'bus_near'",
          [trip.school_id, trip.id])).rows.map(r => r.dedupe_key));
        const insert = async (all: { key: string; payload: object }[]) => {
          const rows = all.filter(r => !existing.has(r.key));
          if (rows.length === 0) return;
          const { rowCount } = await client.query(
            `INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key, payload)
             SELECT $1, $2, 'bus_near', k, p::jsonb FROM unnest($3::text[], $4::text[]) AS x (k, p)
             ON CONFLICT (school_id, dedupe_key) DO NOTHING`,
            [trip.school_id, trip.id, rows.map(r => r.key), rows.map(r => JSON.stringify(r.payload))]);
          alerts += rowCount ?? 0;
        };
        const due = recipients.map(r => ({ r, c: candidates.find(x => x.stopId === r.stop_id)!, stopName: stops.find(s => s.id === r.stop_id)?.name ?? null }));
        await insert(due.filter(d => isDue(d.c, d.r.lead)).map(d => ({
          key: alertKey(d.r, 'lead'),
          payload: { stopId: d.r.stop_id, stopName: d.stopName, guardianId: d.r.guardian_id, phase: 'lead', etaMinutes: etaMinutesFor(d.c, d.r.lead) },
        })));
        // Follow-up for long leads, sent when the lead alert gave a long estimate (10 min or more), so
        // every 'roughly ... we will alert you again' is kept. A short or 'almost at' lead alert already
        // did the job, so the follow-up is recorded as covered and not sent.
        const finals = due.filter(d => d.r.lead >= FOLLOW_UP_FROM_MIN && isDue(d.c, FOLLOW_UP_LEAD_MIN) && !existing.has(alertKey(d.r, 'final')));
        if (finals.length > 0) {
          const { rows: old } = await client.query<{ dedupe_key: string }>(
            `SELECT dedupe_key FROM notification_outbox WHERE school_id = $1 AND dedupe_key = ANY($2::text[])
               AND (payload ->> 'etaMinutes')::int >= 10`,
            [trip.school_id, finals.map(d => alertKey(d.r, 'lead'))]);
          const sent = new Set(old.map(o => o.dedupe_key));
          await insert(finals.map(d => ({
            key: alertKey(d.r, 'final'),
            payload: { stopId: d.r.stop_id, stopName: d.stopName, guardianId: d.r.guardian_id, phase: 'final',
              etaMinutes: etaMinutesFor(d.c, FOLLOW_UP_LEAD_MIN), suppressed: !sent.has(alertKey(d.r, 'lead')) },
          })));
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
