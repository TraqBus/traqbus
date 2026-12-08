// Typed client for the trip API. In dev it uses the fixture-auth headers the
// integration harness uses; the staging/prod build swaps these for a Clerk
// bearer token plus traqbus-role / traqbus-school (ADR 0005).
export type Role = 'dispatcher' | 'crew' | 'guardian';
export type Identity = { school: string; user: string; role: Role };
export type TripStatus = 'scheduled' | 'active' | 'completed';
export type TripRow = { tripId: string; status: TripStatus; studentIds: string[] };
export type Plan = { tripId: string; serviceDate: string; crewId: string; studentIds: string[] };
export type PublishResult = { status: number; body: { tripId?: string; status?: TripStatus; error?: string } };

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
  // Dev only: fixture-auth headers. Vite replaces import.meta.env.DEV with a
  // constant, so this branch is stripped from the production bundle — the fixture
  // headers physically cannot ship. The hosted build attaches a Clerk bearer plus
  // traqbus-role / traqbus-school here instead (ADR 0005).
  if (import.meta.env.DEV) {
    return { ...common, 'x-test-user': id.user, 'x-test-school': id.school, 'x-test-role': id.role };
  }
  const token = await getToken();
  if (!token) return common;
  return { ...common, authorization: `Bearer ${token}`, 'traqbus-school': id.school, 'traqbus-role': id.role };
}

export async function publishTrip(id: Identity, plan: Plan): Promise<PublishResult> {
  const response = await fetch(`${base}/v1/trips`, { method: 'POST', headers: await headers(id), body: JSON.stringify(plan) });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

export async function listTrips(id: Identity, serviceDate: string): Promise<TripRow[]> {
  const response = await fetch(`${base}/v1/trips?serviceDate=${encodeURIComponent(serviceDate)}`, { headers: await headers(id) });
  if (!response.ok) throw new Error(`Could not load trips (${response.status})`);
  const body = (await response.json()) as { trips: TripRow[] };
  return body.trips;
}
