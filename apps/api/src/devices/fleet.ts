// Vehicles and their tracking devices, managed by the school's dispatchers (#94, ADR 0009).
// Replaces scripts/provision-device.mjs for school admins. A device secret is generated here,
// shown once in the create response and stored only as SHA-256. AIS-140 units identify by IMEI
// over TCP and get no usable secret, so none is returned for them.
import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { isId } from '../trips/validation.ts';
import { sha256 } from './ingest.ts';

export type DeviceKind = 'ais140' | 'vendor_feed' | 'other';
// activatedAt null = an AIS-140 unit waiting for a Traqbus operator to confirm it.
// silentOnTrip: the running trip on this bus while an active unit has sent nothing for over
// SILENT_MINUTES, once that trip has run that long too (#98). Null otherwise.
export type FleetDevice = {
  id: string; kind: DeviceKind; activatedAt: string | null; revokedAt: string | null; lastSeenAt: string | null; silentOnTrip: string | null;
};
export const SILENT_MINUTES = 10;
// capacity, active and routeId (the bus's usual route) are the school's own record; a trip names its own bus and route.
export type VehicleDetails = { capacity?: number | null; active?: boolean; routeId?: string | null };
export type Vehicle = { id: string; registration: string; capacity: number | null; active: boolean; routeId: string | null; activeTripId: string | null; devices: FleetDevice[] };

const KINDS = new Set<DeviceKind>(['ais140', 'vendor_feed', 'other']);
const IMEI = /^\d{15}$/;
// Indian registrations look like DL01AB1234 or "DL 1C AA 1111"; stored as typed (trimmed, upper).
const isRegistration = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9 -]{4,20}$/.test(v.trim());
const pgCode = (error: unknown) => (error as { code?: string } | null)?.code;

function requireDispatcher(actor: SchoolActor) {
  if (actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
}

export function fleetStore(pool: Pool) {
  return {
    async list(actor: SchoolActor): Promise<Vehicle[]> {
      requireDispatcher(actor);
      const { rows } = await pool.query<Vehicle>(
        `SELECT v.id, v.registration, v.capacity, v.active, v.route_id AS "routeId",
                (SELECT t.id FROM trips t WHERE t.school_id = v.school_id AND t.vehicle_id = v.id
                 AND t.status = 'active' ORDER BY t.id LIMIT 1) AS "activeTripId",
                coalesce(json_agg(json_build_object('id', d.id, 'kind', d.kind, 'activatedAt', d.activated_at,
                  'revokedAt', d.revoked_at, 'lastSeenAt', d.last_seen_at,
                  'silentOnTrip', CASE WHEN d.revoked_at IS NULL AND d.activated_at IS NOT NULL
                    AND coalesce(d.last_seen_at, '-infinity') < now() - make_interval(mins => $2) THEN
                    (SELECT t.id FROM trips t WHERE t.school_id = v.school_id AND t.vehicle_id = v.id AND t.status = 'active'
                       AND coalesce(t.started_at, '-infinity') < now() - make_interval(mins => $2)
                     ORDER BY t.started_at NULLS FIRST, t.id LIMIT 1) END) ORDER BY d.revoked_at NULLS FIRST, d.id)
                  FILTER (WHERE d.id IS NOT NULL), '[]') AS devices
         FROM vehicles v
         LEFT JOIN tracking_devices d ON d.school_id = v.school_id AND d.vehicle_id = v.id
         WHERE v.school_id = $1
         GROUP BY v.school_id, v.id
         ORDER BY v.active DESC, v.registration COLLATE "C"`,
        [actor.schoolId, SILENT_MINUTES],
      );
      return rows;
    },

    async putVehicle(actor: SchoolActor, vehicleId: string, registration: string, details: VehicleDetails = {}): Promise<{ id: string; registration: string }> {
      requireDispatcher(actor);
      const reg = registration.trim().toUpperCase();
      try {
        // One statement, so a refused route leaves nothing half saved. Only the fields sent are changed.
        const { capacity, active, routeId } = details;
        if (routeId && !(await pool.query('SELECT 1 FROM routes WHERE school_id = $1 AND id = $2 AND archived_at IS NULL', [actor.schoolId, routeId])).rowCount) {
          throw new TripProblem(422, 'Route is unavailable');
        }
        await pool.query(
          `INSERT INTO vehicles AS v (school_id, id, registration, capacity, active, route_id) VALUES ($1, $2, $3, $5, coalesce($6, true), $8)
           ON CONFLICT (school_id, id) DO UPDATE SET registration = EXCLUDED.registration,
             capacity = CASE WHEN $4 THEN EXCLUDED.capacity ELSE v.capacity END, active = coalesce($6, v.active),
             route_id = CASE WHEN $7 THEN EXCLUDED.route_id ELSE v.route_id END`,
          [actor.schoolId, vehicleId, reg, capacity !== undefined, capacity ?? null, active ?? null, routeId !== undefined, routeId ?? null]);
      } catch (error) {
        if (pgCode(error) === '23505') throw new TripProblem(409, 'Another vehicle already has this registration');
        if (pgCode(error) === '23503') throw new TripProblem(422, 'Route is unavailable');
        throw error;
      }
      return { id: vehicleId, registration: reg };
    },

    async addDevice(actor: SchoolActor, vehicleId: string, deviceId: string, kind: DeviceKind): Promise<{ device: FleetDevice; secret?: string }> {
      requireDispatcher(actor);
      if (kind === 'ais140' && !IMEI.test(deviceId)) throw new TripProblem(400, 'An AIS-140 device id must be its 15-digit IMEI');
      const secret = randomBytes(32).toString('base64url');
      try {
        await pool.query(
          // No activated_at: a trigger activates secret-holding kinds; AIS-140 waits for an operator.
          'INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256) VALUES ($1, $2, $3, $4, $5)',
          [deviceId, actor.schoolId, vehicleId, kind, sha256(secret)],
        );
      } catch (error) {
        // Device ids are global. Say nothing about who holds it: support resolves real conflicts.
        if (pgCode(error) === '23505') throw new TripProblem(409, 'This device id cannot be added. Contact Traqbus support.');
        if (pgCode(error) === '23503') throw new TripProblem(404, 'Vehicle not found');
        throw error;
      }
      const device: FleetDevice = { id: deviceId, kind, activatedAt: kind === 'ais140' ? null : new Date().toISOString(), revokedAt: null, lastSeenAt: null, silentOnTrip: null };
      return kind === 'ais140' ? { device } : { device, secret };
    },

    // Revocation is permanent: the id cannot be reused (it is the primary key, and positions
    // reference it). Re-adding a unit means a new id, or a support action.
    async revokeDevice(actor: SchoolActor, vehicleId: string, deviceId: string): Promise<boolean> {
      requireDispatcher(actor);
      const { rowCount } = await pool.query(
        'UPDATE tracking_devices SET revoked_at = now() WHERE id = $1 AND school_id = $2 AND vehicle_id = $3 AND revoked_at IS NULL',
        [deviceId, actor.schoolId, vehicleId],
      );
      return (rowCount ?? 0) > 0;
    },
  };
}
export type FleetStore = ReturnType<typeof fleetStore>;

export function fleetHttp(store: FleetStore, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      if (actor.role !== 'dispatcher') return respond(403, { error: 'Action not allowed' });
      const path = new URL(request.url).pathname;
      if (path === '/v1/vehicles') {
        if (request.method !== 'GET') return respond(405, { error: 'Method not allowed' });
        return respond(200, { vehicles: await store.list(actor) });
      }
      const m = path.match(/^\/v1\/vehicles\/([^/]+)(?:\/devices(?:\/([^/]+)\/(revoke))?)?$/);
      const vehicleId = m ? decodeURIComponent(m[1]) : '';
      if (!m || !isId(vehicleId)) return respond(404, { error: 'Not found' });
      const isDevices = path.endsWith('/devices');
      if (m[3] === 'revoke') {
        const deviceId = decodeURIComponent(m[2]);
        if (!isId(deviceId)) return respond(404, { error: 'Not found' });
        if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
        return (await store.revokeDevice(actor, vehicleId, deviceId))
          ? respond(200, { revoked: true })
          : respond(404, { error: 'No active device with this id on this vehicle' });
      }
      if (isDevices) {
        if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
        const { deviceId, kind } = await readBody(request);
        if (!isId(deviceId)) throw new TripProblem(400, 'Invalid device id');
        if (typeof kind !== 'string' || !KINDS.has(kind as DeviceKind)) throw new TripProblem(400, 'Invalid device kind');
        return respond(201, await store.addDevice(actor, vehicleId, deviceId, kind as DeviceKind));
      }
      if (request.method !== 'PUT') return respond(405, { error: 'Method not allowed' });
      const { registration, capacity, active, routeId } = await readBody(request);
      if (!isRegistration(registration)) throw new TripProblem(400, 'Invalid registration');
      if (capacity !== undefined && capacity !== null && !(Number.isInteger(capacity) && (capacity as number) >= 1 && (capacity as number) <= 100)) throw new TripProblem(400, 'Seats must be a whole number from 1 to 100');
      if (active !== undefined && typeof active !== 'boolean') throw new TripProblem(400, 'active must be true or false');
      if (routeId !== undefined && routeId !== null && !isId(routeId)) throw new TripProblem(400, 'Invalid route');
      return respond(200, { vehicle: await store.putVehicle(actor, vehicleId, registration, { capacity, active, routeId } as VehicleDetails) });
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
