import { ingestLimited } from '../ingest-limits.ts';
import { isValidFix, type Fix, type SchoolActor } from './trip.ts';
import { isFinalSequence, isId, isServiceDate, isUuid } from './validation.ts';

// Planned start, school local time, 24-hour HH:MM.
const isClockTime = (v: unknown): v is string => typeof v === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v);
import { TripProblem, type TripStore } from './postgres.ts';

type Authenticate = (request: Request) => Promise<SchoolActor | undefined>;

export function respond(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

export async function readBody(request: Request, limit = 16_384): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw new TripProblem(400, 'JSON body required');
  const decoder = new TextDecoder();
  let data = '';
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new TripProblem(413, 'Request body too large');
      }
      data += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  let value: unknown;
  try {
    value = JSON.parse(data + decoder.decode());
  } catch {
    throw new TripProblem(400, 'Invalid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TripProblem(400, 'JSON object required');
  return value as Record<string, unknown>;
}

function crewSession(value: unknown): string {
  if (!isUuid(value)) throw new TripProblem(400, 'Capture session required');
  return value.toLowerCase();
}

function needRole(actor: SchoolActor, role: SchoolActor['role']): void {
  if (actor.role !== role) throw new TripProblem(403, 'Action not allowed');
}

export function tripHttp(store: TripStore, authenticate: Authenticate, reportError: (error: unknown) => void) {
  // The host must supply verified identity and current tenant membership.
  return async (request: Request): Promise<Response> => {
    const { pathname: path, searchParams } = new URL(request.url);
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });

      if (path === '/v1/trips' && request.method === 'GET') {
        const dates = searchParams.getAll('serviceDate');
        if (dates.length !== 1 || !isServiceDate(dates[0])) throw new TripProblem(400, 'Invalid service date');
        return respond(200, { trips: await store.listForDate(actor, dates[0]) });
      }

      if (path === '/v1/crew' && request.method === 'GET') {
        needRole(actor, 'dispatcher');
        return respond(200, { crew: await store.listCrew(actor) });
      }

      if (path === '/v1/students' && request.method === 'GET') {
        // Guardians see their linked children; dispatchers see the school roster (route assignment).
        if (actor.role === 'dispatcher') {
          const roster = await store.listStudentsForSchool(actor);
          // Capped at 5000; say so instead of silently cutting the list.
          return respond(200, roster.length > 5000 ? { students: roster.slice(0, 5000), truncated: true } : { students: roster });
        }
        needRole(actor, 'guardian');
        return respond(200, { students: await store.listStudentsForGuardian(actor) });
      }

      if (path === '/v1/trips' && request.method === 'POST') {
        needRole(actor, 'dispatcher');
        const { tripId, crewId, studentIds, serviceDate, vehicleId = null, locationSource = 'phone', routeId = null, plannedStart = null } = await readBody(request);
        if (!isUuid(tripId) || !isId(crewId) || !isServiceDate(serviceDate) || !Array.isArray(studentIds) ||
          studentIds.length === 0 || studentIds.length > 100 || !studentIds.every(isId) ||
          new Set(studentIds).size !== studentIds.length ||
          (locationSource !== 'phone' && locationSource !== 'device') ||
          (vehicleId !== null && !isId(vehicleId)) || (locationSource === 'device' && vehicleId === null) ||
          (routeId !== null && !isId(routeId)) || (plannedStart !== null && !isClockTime(plannedStart))) {
          throw new TripProblem(400, 'Invalid trip plan');
        }
        const result = await store.publish(actor, tripId.toLowerCase(), crewId, studentIds, serviceDate,
          { locationSource, vehicleId: vehicleId as string | null, routeId: routeId as string | null, plannedStart: plannedStart as string | null });
        return respond(result.created ? 201 : 200, { tripId: result.tripId, status: result.status });
      }

      if (path === '/v1/trips/repeat' && request.method === 'POST') {
        needRole(actor, 'dispatcher');
        const { serviceDate, fromDate = null, preview = false } = await readBody(request);
        if (!isServiceDate(serviceDate) || (fromDate !== null && !isServiceDate(fromDate)) || typeof preview !== 'boolean') throw new TripProblem(400, 'Invalid service date');
        return respond(200, await store.repeat(actor, serviceDate, fromDate as string | null, preview));
      }

      const route = path.match(/^\/v1\/trips\/([^/]+)\/(start|end|fixes|students\/([^/]+))$/);
      if (!route || !isUuid(route[1])) return respond(404, { error: 'Route not found' });
      const [, tripId, action, studentId] = route;

      if (request.method === 'GET' && isId(studentId)) {
        needRole(actor, 'guardian');
        if (!await store.allowActorRequest(actor, 'guardian')) return ingestLimited();
        return respond(200, await store.guardianSnapshot(actor, tripId, studentId));
      }
      if (request.method === 'POST' && (action === 'start' || action === 'end' || action === 'fixes')) {
        needRole(actor, 'crew');
        if (action === 'start') return respond(200, await store.transition(actor, tripId, { action }));
        if (action === 'fixes' && !await store.allowActorRequest(actor, 'crew')) return ingestLimited();
        const body = await readBody(request);
        const session = crewSession(body.captureSession);
        if (action === 'end') {
          const finalSequence = body.finalSequence;
          if (!isFinalSequence(finalSequence)) {
            throw new TripProblem(400, 'Invalid final location sequence');
          }
          return respond(200, await store.transition(actor, tripId, { action, captureSession: session, finalSequence }));
        }
        const { sequence, latitude, longitude, capturedAt } = body;
        const fix = { sequence, latitude, longitude, capturedAt } as Fix;
        if (!isValidFix(fix)) throw new TripProblem(400, 'Invalid location fix');
        return respond(200, await store.recordFix(actor, tripId, session, fix));
      }

      return respond(404, { error: 'Route not found' });
    } catch (error) {
      if (error instanceof TripProblem && error.status === 429) return ingestLimited();
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
