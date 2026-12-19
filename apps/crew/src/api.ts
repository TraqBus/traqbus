// App binding for the shared client. Dev uses fixture headers (DEV is a build-time
// constant, so the fixture adapter is dropped from production bundles); production uses the
// OIDC bearer from the identity provider via setTokenSource().
import { createClient, type AuthAdapter, type Session } from '../../../packages/api-client/src/index.ts';
import { bearerAuth } from '../../../packages/api-client/src/bearer.ts';
import { fixtureAuth } from '../../../packages/api-client/src/fixture.ts';

type TokenSource = () => Promise<string | null>;
let getToken: TokenSource = async () => null;
export function setTokenSource(source: TokenSource): void { getToken = source; }
const bearer = bearerAuth(() => getToken());
const auth: AuthAdapter = { headers: (s: Session) => (import.meta.env.DEV ? fixtureAuth : bearer).headers(s) };
const client = createClient({ baseUrl: import.meta.env.VITE_API_URL ?? '', auth });

export type { EndResult, Fix, FixResult, StartResult, TripRow, TripStatus } from '../../../packages/api-client/src/index.ts';
import type { Fix, Mark } from '../../../packages/api-client/src/index.ts';
export type Identity = { school: string; user: string };
const as = (id: Identity): Session => ({ ...id, role: 'crew' });

export const listTrips = (id: Identity, serviceDate: string) => client.listTrips(as(id), serviceDate);
export const startTrip = (id: Identity, tripId: string) => client.startTrip(as(id), tripId);
export const recordFix = (id: Identity, tripId: string, captureSession: string, fix: Fix) =>
  client.recordFix(as(id), tripId, captureSession, fix);
export const listAttendance = (id: Identity, tripId: string) => client.listAttendance(as(id), tripId);
export const crewIncidents = (id: Identity) => client.crewIncidents(as(id));
export const markAttendance = (id: Identity, tripId: string, mark: Mark) => client.markAttendance(as(id), tripId, mark);
export const endTrip = (id: Identity, tripId: string, captureSession: string, finalSequence: number) =>
  client.endTrip(as(id), tripId, captureSession, finalSequence);

// School operations (ADR 0018). Call as ops.method(as(identity), ...).
export const ops = client;
export { as };
export type { Membership } from '../../../packages/api-client/src/index.ts';
// This app's memberships for the signed-in user (production identity; /v1/me ignores school).
export const loadMemberships = async () =>
  (await client.memberships({ school: '', user: '', role: 'crew' })).filter(m => m.role === 'crew');
// Claim an invite code (ADR 0014). Needs only the sign-in; refusals throw ApiError with body.reason.
export const claimInvite = (code: string) => client.claimInvitation({ school: '', user: '', role: 'crew' }, code);
export { ApiError } from '../../../packages/api-client/src/index.ts';
export type { ClaimRefusal, ClaimResult } from '../../../packages/api-client/src/index.ts';
// Report that the trip is running late (ADR 0015). Advisory: parents are told, the trip runs as planned.
export const reportDelay = (id: Identity, tripId: string, minutes: number, note?: string) => client.reportDelay(as(id), tripId, minutes, note);
