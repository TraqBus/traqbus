// Clerk sign-in for the crew app (ADR 0005, ADR 0014). The session token must be readable
// outside React: Android wakes the background location task with no screen mounted, and that
// task uploads fixes with the crew member's token. So the token comes from Clerk's singleton,
// loaded here if the screen has not loaded it, with the session kept in the secure store.
import { getClerkInstance } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { setTokenSource } from './api.ts';

export const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
export { tokenCache };

let loading: Promise<void> | null = null;

export async function sessionToken(): Promise<string | null> {
  if (!publishableKey) return null;
  const clerk = getClerkInstance({ publishableKey, tokenCache });
  if (!clerk.loaded) {
    // Same options the provider uses on native; the provider skips load() once this has run.
    loading ??= clerk.load({ standardBrowser: false, experimental: { runtimeEnvironment: 'headless' } }).finally(() => { loading = null; });
    await loading;
  }
  return (await clerk.session?.getToken()) ?? null;
}

setTokenSource(sessionToken);
