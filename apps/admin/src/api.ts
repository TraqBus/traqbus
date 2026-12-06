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

function headers(id: Identity): Record<string, string> {
  return { 'x-test-user': id.user, 'x-test-school': id.school, 'x-test-role': id.role, 'content-type': 'application/json' };
}

export async function publishTrip(id: Identity, plan: Plan): Promise<PublishResult> {
  const response = await fetch(`${base}/v1/trips`, { method: 'POST', headers: headers(id), body: JSON.stringify(plan) });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

export async function listTrips(id: Identity, serviceDate: string): Promise<TripRow[]> {
  const response = await fetch(`${base}/v1/trips?serviceDate=${encodeURIComponent(serviceDate)}`, { headers: headers(id) });
  if (!response.ok) throw new Error(`Could not load trips (${response.status})`);
  const body = (await response.json()) as { trips: TripRow[] };
  return body.trips;
}
