// App binding for the shared client. Metro does not tree-shake, so the dev-only fixture adapter
// is loaded with a __DEV__-guarded require that release builds drop (CI greps the bundle).
import { createClient, type AuthAdapter, type Session } from '../../../packages/api-client/src/index.ts';
import { bearerAuth } from '../../../packages/api-client/src/bearer.ts';

type TokenSource = () => Promise<string | null>;
let getToken: TokenSource = async () => null;
export function setTokenSource(source: TokenSource): void { getToken = source; }

const bearer = bearerAuth(() => getToken());
// A dev build with a Clerk key signs in for real; without one it uses the fixture headers.
export const usesFixture = __DEV__ && !process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
const auth: AuthAdapter = __DEV__ && !process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY
  ? (require('../../../packages/api-client/src/fixture.ts') as typeof import('../../../packages/api-client/src/fixture.ts')).fixtureAuth
  : bearer;
export const api = createClient({ baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8080', auth });
export const guardianSession = (school: string, user: string): Session => ({ school, user, role: 'guardian' });
// Pilot tile style: OpenFreeMap (OSM data, no key, no per-view fee). One setting to swap provider.
export const MAP_STYLE = process.env.EXPO_PUBLIC_MAP_STYLE ?? 'https://tiles.openfreemap.org/styles/dark';
