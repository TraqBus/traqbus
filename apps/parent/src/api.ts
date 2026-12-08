// Typed client for the guardian (Parent) views. Dev uses fixture-auth headers,
// gated on import.meta.env.DEV so they are stripped from the production bundle;
// the hosted build attaches a Clerk bearer + traqbus-role/traqbus-school (ADR 0005).
export type Identity = { school: string; user: string };
export type TripStatus = 'scheduled' | 'active' | 'completed';
export type Freshness = 'fresh' | 'stale' | 'unavailable' | 'completed';
export type Student = { studentId: string; rosterNumber: string };
export type TripRow = { tripId: string; status: TripStatus; studentIds: string[] };
export type Fix = { sequence: number; latitude: number; longitude: number; capturedAt: number; receiveAgeMs: number };
export type Snapshot = { status: TripStatus; freshness: Freshness; latest: Fix | null };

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
    return { ...common, 'x-test-user': id.user, 'x-test-school': id.school, 'x-test-role': 'guardian' };
  }
  const token = await getToken();
  if (!token) return common;
  return { ...common, authorization: `Bearer ${token}`, 'traqbus-school': id.school, 'traqbus-role': 'guardian' };
}

async function get<T>(id: Identity, path: string): Promise<T> {
  const response = await fetch(`${base}${path}`, { headers: await headers(id) });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return (await response.json()) as T;
}

export async function listStudents(id: Identity): Promise<Student[]> {
  return (await get<{ students: Student[] }>(id, '/v1/students')).students;
}

export async function listTrips(id: Identity, serviceDate: string): Promise<TripRow[]> {
  return (await get<{ trips: TripRow[] }>(id, `/v1/trips?serviceDate=${encodeURIComponent(serviceDate)}`)).trips;
}

export async function getSnapshot(id: Identity, tripId: string, studentId: string): Promise<Snapshot> {
  return get<Snapshot>(id, `/v1/trips/${encodeURIComponent(tripId)}/students/${encodeURIComponent(studentId)}`);
}
