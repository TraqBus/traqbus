// Compliance routes for school dispatchers (ADR 0015): per-bus profiles (#99), the school's
// over-speed limit and the monthly report (#128).
import type { Authenticate } from '../auth.ts';
import { readBody, respond } from '../trips/http.ts';
import { TripProblem } from '../trips/postgres.ts';
import { isId } from '../trips/validation.ts';
import { parseProfile, requireDispatcher, type ProfileStore } from './profiles.ts';
import type { ReportStore } from './report.ts';

export const COMPLIANCE_PATH = /^\/v1\/compliance(?:\/(settings|report)|\/vehicles\/([^/]+))?$/;

export type ComplianceDeps = { profiles: ProfileStore; report: ReportStore };

export function complianceHttp(deps: ComplianceDeps, authenticate: Authenticate, reportError: (error: unknown) => void) {
  const { profiles, report } = deps;
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      requireDispatcher(actor);
      const m = new URL(request.url).pathname.match(COMPLIANCE_PATH);
      if (!m) return respond(404, { error: 'Not found' });
      const [, settings, vehicleId] = m;
      const method = request.method;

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
        if (method === 'PUT') return respond(200, { vehicle: await profiles.save(actor, vehicleId, parseProfile(await readBody(request))) });
        if (method === 'DELETE') return respond(200, { vehicle: await profiles.save(actor, vehicleId, { documents: [], driver: null, attendant: null }) });
        return respond(405, { error: 'Method not allowed' });
      }
      if (method !== 'GET') return respond(405, { error: 'Method not allowed' });
      return respond(200, await profiles.list(actor));
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
