import { isValidFix, type Fix, type SchoolActor } from './trip.ts';
import { TripProblem, type TripStore } from './postgres.ts';

type Authenticate = (request: Request) => Promise<SchoolActor | undefined>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function respond(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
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
      if (bytes > 16_384) {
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

function id(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value);
}

function isServiceDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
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
    const path = new URL(request.url).pathname;
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });

      if (path === '/v1/trips' && request.method === 'POST') {
        needRole(actor, 'dispatcher');
        const { tripId, crewId, studentIds, serviceDate } = await readBody(request);
        if (!isUuid(tripId) || !id(crewId) || !isServiceDate(serviceDate) || !Array.isArray(studentIds) ||
          studentIds.length === 0 || studentIds.length > 100 || !studentIds.every(id) ||
          new Set(studentIds).size !== studentIds.length) {
          throw new TripProblem(400, 'Invalid trip plan');
        }
        const result = await store.publish(actor, tripId.toLowerCase(), crewId, studentIds, serviceDate);
        return respond(result.created ? 201 : 200, { tripId: result.tripId, status: result.status });
      }

      const route = path.match(/^\/v1\/trips\/([^/]+)\/(start|end|fixes|students\/([^/]+))$/);
      if (!route || !isUuid(route[1])) return respond(404, { error: 'Route not found' });
      const [, tripId, action, studentId] = route;

      if (request.method === 'GET' && id(studentId)) {
        needRole(actor, 'guardian');
        return respond(200, await store.guardianSnapshot(actor, tripId, studentId));
      }
      if (request.method === 'POST' && (action === 'start' || action === 'end' || action === 'fixes')) {
        needRole(actor, 'crew');
        if (action === 'start') return respond(200, await store.transition(actor, tripId, { action }));
        const body = await readBody(request);
        const session = crewSession(body.captureSession);
        if (action === 'end') {
          const finalSequence = body.finalSequence;
          if (typeof finalSequence !== 'number' || !Number.isSafeInteger(finalSequence) || finalSequence < 0) {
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
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
