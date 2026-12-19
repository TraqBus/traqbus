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

export type { Freshness, Snapshot, Student, TripRow, TripStatus } from '../../../packages/api-client/src/index.ts';
export type Identity = { school: string; user: string };
type Lang = import('../../../packages/i18n/src/index.ts').Lang;
const as = (id: Identity): Session => ({ ...id, role: 'guardian' });

export const listStudents = (id: Identity) => client.listStudents(as(id));
export const listTrips = (id: Identity, serviceDate: string) => client.listTrips(as(id), serviceDate);
export const getSnapshot = (id: Identity, tripId: string, studentId: string) => client.getSnapshot(as(id), tripId, studentId);
export const getAlertPreferences = (id: Identity) => client.getAlertPreferences(as(id));
export const setAlertPreferences = (id: Identity, leadMinutes: number) => client.setAlertPreferences(as(id), leadMinutes);
export const setLanguage = (id: Identity, language: Lang) => client.setLanguage(as(id), language);

// School operations (ADR 0018). Call as ops.method(as(identity), ...).
export const ops = client;
export { as };
export type { Membership } from '../../../packages/api-client/src/index.ts';
// This app's memberships for the signed-in user (production identity; /v1/me ignores school).
export const loadMemberships = async () =>
  (await client.memberships({ school: '', user: '', role: 'guardian' })).filter(m => m.role === 'guardian');
// Claim an invite code (ADR 0014). Needs only the sign-in; refusals throw ApiError with body.reason.
export const claimInvite = (code: string) => client.claimInvitation({ school: '', user: '', role: 'guardian' }, code);
export { ApiError } from '../../../packages/api-client/src/index.ts';
export type { ClaimRefusal, ClaimResult } from '../../../packages/api-client/src/index.ts';
