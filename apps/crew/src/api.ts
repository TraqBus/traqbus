// Typed client for the Crew (driver) console. This is the only panel that WRITES
// GPS: it starts a trip, streams location fixes, and ends it. Dev uses fixture-auth
// headers gated on import.meta.env.DEV so they are stripped from the production
// bundle; the hosted build attaches a Clerk bearer + traqbus-role/traqbus-school (ADR 0005).
export type Identity = { school: string; user: string };
export type TripStatus = 'scheduled' | 'active' | 'completed';
export type TripRow = { tripId: string; status: TripStatus; studentIds: string[] };
export type StartResult = { status: TripStatus; captureSession: string };
export type FixResult = { outcome: 'recorded' | 'duplicate' };
export type EndResult = { status: TripStatus };
export type Fix = { sequence: number; latitude: number; longitude: number; capturedAt: number };

const base: string = import.meta.env.VITE_API_URL ?? '';

// The Clerk session token source. The prod ClerkProvider bridge sets this once Clerk is
// ready (main.tsx); it defaults to null so dev and an unconfigured prod build still run.
// getToken() with no template returns Clerk's default session JWT, which the server
// verifies by azp (it has no aud) per ADR 0005.
type TokenSource = () => Promise<string | null>;
let getToken: TokenSource = async () => null;
export function setTokenSource(source: TokenSource): void { getToken = source; }

async function headers(id: Identity): Promise<Record<string, string>> {
  const common = { 'content-type': 'application/json' };
  if (import.meta.env.DEV) {
    return { ...common, 'x-test-user': id.user, 'x-test-school': id.school, 'x-test-role': 'crew' };
  }
  const token = await getToken();
  if (!token) return common;
  return { ...common, authorization: `Bearer ${token}`, 'traqbus-school': id.school, 'traqbus-role': 'crew' };
}

async function send<T>(id: Identity, path: string, method: 'GET' | 'POST', body?: unknown): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: await headers(id),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return (await response.json()) as T;
}

export async function listTrips(id: Identity, serviceDate: string): Promise<TripRow[]> {
  return (await send<{ trips: TripRow[] }>(id, `/v1/trips?serviceDate=${encodeURIComponent(serviceDate)}`, 'GET')).trips;
}

export async function startTrip(id: Identity, tripId: string): Promise<StartResult> {
  return send<StartResult>(id, `/v1/trips/${encodeURIComponent(tripId)}/start`, 'POST');
}

export async function recordFix(id: Identity, tripId: string, captureSession: string, fix: Fix): Promise<FixResult> {
  return send<FixResult>(id, `/v1/trips/${encodeURIComponent(tripId)}/fixes`, 'POST', { captureSession, ...fix });
}

export async function endTrip(id: Identity, tripId: string, captureSession: string, finalSequence: number): Promise<EndResult> {
  return send<EndResult>(id, `/v1/trips/${encodeURIComponent(tripId)}/end`, 'POST', { captureSession, finalSequence });
}
