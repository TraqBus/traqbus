// Clerk sign-in for the crew app (ADR 0005, ADR 0014). The session token must be readable
// outside React: Android wakes the background location task with no screen mounted, and that
// task uploads fixes with the crew member's token. So the token comes from Clerk's singleton,
// loaded here if nothing has loaded it yet, with the session kept in the secure store.
// Unverified on a device so far (releases/sellable-pilot.md has the test).
import { getClerkInstance } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { setTokenSource } from './api.ts';

export const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
// Optional Clerk JWT template that adds an `aud` claim (staging.md: native tokens and azp).
const template = process.env.EXPO_PUBLIC_CLERK_JWT_TEMPLATE || undefined;
export { tokenCache };

// A load that never settles is deliberately not dropped on timeout: starting another would put
// two loads on one instance. Each read then waits this long and returns null.
const TOKEN_TIMEOUT_MS = 10_000;
let loading: Promise<void> | null = null;

// One load for the whole app. The provider's own guard only checks `loaded`, not a load in
// flight, so the gate waits on this before mounting ClerkProvider (no second load on top).
export function loadClerk(): Promise<void> {
  if (!publishableKey) return Promise.resolve();
  const clerk = getClerkInstance({ publishableKey, tokenCache });
  if (clerk.loaded) return Promise.resolve();
  loading ??= clerk.load({ standardBrowser: false, experimental: { runtimeEnvironment: 'headless' } }).finally(() => { loading = null; });
  return loading;
}

const within = <T,>(work: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([work, new Promise<null>(resolve => setTimeout(() => resolve(null), ms))]);

// Null when signed out, offline, or stuck: a background read must never hold up the upload
// queue (Clerk can wait for the app to become active, which never happens headless). A null
// token fails the upload with 401, the fixes stay queued, and the trip screen says to sign in.
export async function sessionToken(): Promise<string | null> {
  if (!publishableKey) return null;
  try {
    return await within((async () => {
      await loadClerk();
      const clerk = getClerkInstance({ publishableKey, tokenCache });
      return (await clerk.session?.getToken(template ? { template } : undefined)) ?? null;
    })(), TOKEN_TIMEOUT_MS);
  } catch {
    return null;
  }
}

setTokenSource(sessionToken);
