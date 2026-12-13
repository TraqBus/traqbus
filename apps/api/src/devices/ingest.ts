// Hardware location ingestion. A tracking device (AIS-140 VLTD, or a vendor-feed adapter)
// authenticates with its own per-device secret, not a user session, and pushes batches of
// positions. Positions are stored per vehicle, apart from phone fixes; a trip only reads
// them when it declares location_source = 'device'. Pull adapters for existing GPS vendors
// call deviceStore().record() directly, so every source lands in the same canonical store.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { ingestLimited, takeIngestSlot } from '../ingest-limits.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { isId } from '../trips/validation.ts';

// speedKmh and live are optional: adapters that know them pass them, the HTTPS path does not.
export type Position = { capturedAt: number; latitude: number; longitude: number; speedKmh?: number | null; live?: boolean | null };
export type DeviceEvent = {
  kind: 'emergency' | 'health'; capturedAt: number | null; live: boolean;
  latitude: number | null; longitude: number | null; fields: string[];
};
export type Capture = { remote: string; imei: string | null; packet: string; outcome: string };
const CAPTURE_RETENTION = "interval '7 days'";
export type Device = { schoolId: string; vehicleId: string };

export const MAX_BATCH = 100;
// Readings more than this far in the future are rejected: a bad device clock (or a leaked
// secret) must not pin a frozen position that always looks fresh.
export const MAX_CLOCK_SKEW_MS = 60_000;

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function isValidPosition(value: unknown, now = Date.now()): value is Position {
  if (!value || typeof value !== 'object') return false;
  const { capturedAt, latitude, longitude } = value as Record<string, unknown>;
  return Number.isSafeInteger(capturedAt) && (capturedAt as number) >= 0 &&
    (capturedAt as number) <= now + MAX_CLOCK_SKEW_MS &&
    typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

export function deviceStore(pool: Pool) {
  // Last heard from, at most one write per device per 30 s.
  const touch = async (deviceId: string) => {
    await pool.query(
      "UPDATE tracking_devices SET last_seen_at = now() WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '30 seconds')",
      [deviceId],
    );
  };
  return {
    async allowPacket(deviceId: string, device: Device): Promise<boolean> {
      return takeIngestSlot(pool, device.schoolId, 'device', deviceId);
    },

    async authenticate(deviceId: string, secret: string): Promise<Device | undefined> {
      const { rows } = await pool.query<{ school_id: string; vehicle_id: string; secret_sha256: string }>(
        'SELECT school_id, vehicle_id, secret_sha256 FROM tracking_devices WHERE id = $1 AND revoked_at IS NULL AND activated_at IS NOT NULL',
        [deviceId],
      );
      // Compare in constant time even for unknown devices, so timing does not reveal ids.
      const expected = Buffer.from(rows[0]?.secret_sha256 ?? '0'.repeat(64), 'hex');
      const matches = timingSafeEqual(expected, Buffer.from(sha256(secret), 'hex'));
      return matches && rows[0] ? { schoolId: rows[0].school_id, vehicleId: rows[0].vehicle_id } : undefined;
    },

    // AIS-140 units have no secret: they identify by IMEI (the device id) over TCP. Only
    // active devices provisioned as kind 'ais140' are accepted by the gateway.
    async findAis140(imei: string): Promise<Device | undefined> {
      const { rows } = await pool.query<{ school_id: string; vehicle_id: string }>(
        "SELECT school_id, vehicle_id FROM tracking_devices WHERE id = $1 AND kind = 'ais140' AND revoked_at IS NULL AND activated_at IS NOT NULL",
        [imei],
      );
      return rows[0] ? { schoolId: rows[0].school_id, vehicleId: rows[0].vehicle_id } : undefined;
    },

    async record(deviceId: string, device: Device, positions: Position[]) {
      const { rowCount } = await pool.query(
        `INSERT INTO vehicle_positions (device_id, school_id, vehicle_id, captured_at, latitude, longitude, speed_kmh, live)
         SELECT $1, $2, $3, p.captured_at, p.latitude, p.longitude, p.speed_kmh, p.live
         FROM unnest($4::bigint[], $5::float8[], $6::float8[], $7::real[], $8::boolean[]) AS p(captured_at, latitude, longitude, speed_kmh, live)
         ON CONFLICT (device_id, captured_at) DO NOTHING`,
        [deviceId, device.schoolId, device.vehicleId,
          positions.map(p => p.capturedAt), positions.map(p => p.latitude), positions.map(p => p.longitude),
          positions.map(p => p.speedKmh ?? null), positions.map(p => p.live ?? null)],
      );
      const accepted = rowCount ?? 0;
      return { accepted, duplicates: positions.length - accepted };
    },

    touch,

    // Panic and health packets. A replayed (buffered) emergency is stored once.
    // A new live panic also opens an incident for the dispatchers, or joins the vehicle's open one
    // if it was last pressed within 10 minutes (ADR 0011). One transaction, so the press and its
    // incident commit together: a failure stores neither, no ACK is sent and the unit resends.
    // A buffered panic is evidence only and opens nothing (ADR 0011, point 4).
    async recordEvent(deviceId: string, device: Device, event: DeviceEvent): Promise<boolean> {
      const alarm = event.kind === 'emergency' && event.live;
      // Live panics take a per-vehicle lock first, so two presses at once (two units, or a
      // reconnect) cannot both open an incident. The lock is its own statement: a lock inside the
      // CTE would not refresh the snapshot the join reads.
      const client = alarm ? await pool.connect() : null;
      const db = client ?? pool;
      try {
        if (client) {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['panic:' + device.schoolId + ':' + device.vehicleId]);
        }
        const { rows } = await db.query<{ stored: number }>(
          `WITH ev AS (
             INSERT INTO device_events (device_id, school_id, vehicle_id, kind, captured_at, live, latitude, longitude, fields)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (device_id, captured_at) WHERE kind = 'emergency' DO NOTHING
             RETURNING id
           ), joined AS (
             UPDATE panic_incidents SET presses = presses + 1, last_press_at = now(),
               last_latitude = coalesce($7, last_latitude), last_longitude = coalesce($8, last_longitude)
             WHERE $10::boolean AND EXISTS (SELECT 1 FROM ev) AND school_id = $2 AND vehicle_id = $3
               AND resolved_at IS NULL AND last_press_at > now() - interval '10 minutes'
             RETURNING id
           ), opened AS (
             INSERT INTO panic_incidents (school_id, id, vehicle_id, device_id, trip_id, latitude, longitude, last_latitude, last_longitude)
             SELECT $2, gen_random_uuid(), $3, $1,
               -- The trip only when exactly one is running on this bus; otherwise none, never a guess.
               (SELECT CASE WHEN count(*) = 1 THEN min(t.id::text)::uuid END FROM trips t
                WHERE t.school_id = $2 AND t.vehicle_id = $3 AND t.status = 'active'),
               $7, $8, $7, $8
             WHERE $10::boolean AND EXISTS (SELECT 1 FROM ev) AND NOT EXISTS (SELECT 1 FROM joined)
             RETURNING id
           )
           SELECT (SELECT count(*) FROM ev)::int AS stored, (SELECT count(*) FROM opened)::int AS opened`,
          [deviceId, device.schoolId, device.vehicleId, event.kind, event.capturedAt, event.live, event.latitude, event.longitude, event.fields, alarm],
        );
        if (client) await client.query('COMMIT');
        return (rows[0]?.stored ?? 0) > 0;
      } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client?.release();
      }
    },

    async capture(entry: Capture) {
      await pool.query('INSERT INTO gateway_captures (remote, imei, packet, outcome) VALUES ($1, $2, $3, $4)',
        [entry.remote.slice(0, 100), entry.imei, entry.packet.slice(0, 2048), entry.outcome.slice(0, 100)]);
    },

    // Health rows are diagnostics, kept 30 days. Emergencies are incident evidence and are kept.
    async purgeHealth(): Promise<number> {
      const { rowCount } = await pool.query("DELETE FROM device_events WHERE kind = 'health' AND received_at < now() - interval '30 days'");
      return rowCount ?? 0;
    },

    async purgeCaptures(): Promise<number> {
      const { rowCount } = await pool.query(`DELETE FROM gateway_captures WHERE received_at < now() - ${CAPTURE_RETENTION}`);
      return rowCount ?? 0;
    },
  };
}

export type DeviceStore = ReturnType<typeof deviceStore>;

export function deviceIngestHttp(store: DeviceStore, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    const match = new URL(request.url).pathname.match(/^\/v1\/devices\/([^/]+)\/positions$/);
    if (!match || !isId(match[1])) return respond(404, { error: 'Route not found' });
    if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
    try {
      const header = request.headers.get('authorization') ?? '';
      const secret = header.startsWith('Bearer ') ? header.slice(7) : '';
      const device = secret && secret.length <= 256 ? await store.authenticate(match[1], secret) : undefined;
      if (!device) return respond(401, { error: 'Device not recognised' });
      if (!await store.allowPacket(match[1], device)) return ingestLimited();
      const { positions } = await readBody(request);
      if (!Array.isArray(positions) || positions.length === 0 || positions.length > MAX_BATCH ||
        !positions.every(position => isValidPosition(position))) {
        throw new TripProblem(400, 'Invalid positions');
      }
      const result = await store.record(match[1], device, positions);
      store.touch(match[1]).catch(reportError); // last seen is best effort, never fails ingest
      return respond(200, result);
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
