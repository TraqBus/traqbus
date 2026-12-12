// App binding for the shared client. __DEV__ is a Metro build-time constant. Metro does not
// tree-shake imports, so the dev-only fixture adapter is pulled in with a guarded require that
// constant folding removes from release bundles (CI greps the bundle to prove it).
import { createClient, type AuthAdapter, type Session } from '../../../packages/api-client/src/index.ts';
import { bearerAuth } from '../../../packages/api-client/src/bearer.ts';

type TokenSource = () => Promise<string | null>;
let getToken: TokenSource = async () => null;
// Set by the identity provider integration once signed in (works outside React, so the
// background task can authenticate too).
export function setTokenSource(source: TokenSource): void { getToken = source; }

const bearer = bearerAuth(() => getToken());
// A dev build with a Clerk key signs in for real; without one it uses the fixture headers.
const auth: AuthAdapter = __DEV__ && !process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY
  ? (require('../../../packages/api-client/src/fixture.ts') as typeof import('../../../packages/api-client/src/fixture.ts')).fixtureAuth
  : bearer;
export const api = createClient({ baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8080', auth });
export const usesFixture = __DEV__ && !process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
export const crewSession = (school: string, user: string): Session => ({ school, user, role: 'crew' });
