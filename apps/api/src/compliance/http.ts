// Compliance routes for school dispatchers (ADR 0016): per-bus profiles (#99), the school's
// over-speed limit, the monthly report (#128), the VAHAN lookup seam (#129) and the trip audit
// log check (#100).
import type { Authenticate } from '../auth.ts';
import { readBody, respond } from '../trips/http.ts';
import { TripProblem } from '../trips/postgres.ts';
import { isId } from '../trips/validation.ts';
import { parseProfile, requireDispatcher, type ProfileStore } from './profiles.ts';
import type { ReportStore } from './report.ts';
import type { VahanProvider } from './vahan.ts';
import { exportAudit, verifyChain } from './audit.ts';
import type { Pool } from 'pg';

export const COMPLIANCE_PATH = /^\/v1\/compliance(?:\/(settings|report|audit(?:\/export)?)|\/vehicles\/([^/]+)(?:\/(vahan))?)?$/;

export type ComplianceDeps = { profiles: ProfileStore; report: ReportStore; vahan: VahanProvider; pool: Pool };

export function complianceHttp(deps: ComplianceDeps, authenticate: Authenticate, reportError: (error: unknown) => void) {
  const { profiles, report, vahan, pool } = deps;
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      requireDispatcher(actor);
      const m = new URL(request.url).pathname.match(COMPLIANCE_PATH);
      if (!m) return respond(404, { error: 'Not found' });
      const [, settings, vehicleId, lookup] = m;
      const method = request.method;

      if (settings === 'audit' || settings === 'audit/export') {
        if (method !== 'GET') return respond(405, { error: 'Method not allowed' });
        if (settings === 'audit/export') return await exportAudit(pool, actor.schoolId);
        return respond(200, await verifyChain(pool, actor.schoolId));
      }
      if (settings === 'report') {
        if (method !== 'GET') return respond(405, { error: 'Method not allowed' });
        return respond(200, await report.monthly(actor, new URL(request.url).searchParams.get('month') ?? ''));
      }
      if (settings) {
        if (method !== 'PUT') return respond(405, { error: 'Method not allowed' });
        const { speedLimitKmh } = await readBody(request);
        if (typeof speedLimitKmh !== 'number' || !Number.isInteger(speedLimitKmh) || speedLimitKmh < 1 || speedLimitKmh > 200) {
          throw new TripProblem(400, 'Speed limit must be a whole number from 1 to 200');
        }
        await profiles.setSpeedLimit(actor, speedLimitKmh);
        return respond(200, { speedLimitKmh });
      }
      if (vehicleId) {
        if (!isId(vehicleId)) return respond(404, { error: 'Not found' });
        if (lookup) {
          if (method !== 'POST') return respond(405, { error: 'Method not allowed' });
          if (!vahan.live) return respond(501, { error: 'VAHAN lookup is not configured' });
          const registration = await profiles.registration(actor, vehicleId);
          if (!registration) return respond(404, { error: 'Vehicle not found' });
          let record;
          try {
            record = await vahan.lookup(registration);
          } catch (error) {
            reportError(error);
            return respond(502, { error: 'VAHAN lookup failed' });
          }
          // Shown to the dispatcher to compare and copy; nothing is saved here.
          return respond(200, { record: record ?? null });
        }
        if (method === 'PUT') return respond(200, { vehicle: await profiles.save(actor, vehicleId, parseProfile(await readBody(request))) });
        if (method === 'DELETE') return respond(200, { vehicle: await profiles.save(actor, vehicleId, { documents: [], driver: null, attendant: null }) });
        return respond(405, { error: 'Method not allowed' });
      }
      if (method !== 'GET') return respond(405, { error: 'Method not allowed' });
      return respond(200, { ...(await profiles.list(actor)), vahan: vahan.live });
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
