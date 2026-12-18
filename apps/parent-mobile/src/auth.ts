// Clerk sign-in for the parent app (ADR 0005, ADR 0014), the same setup as the crew app: the
// token comes from Clerk's singleton so the API client can read it outside React, with the
// session kept in the secure store. Unverified on a device so far.
import { getClerkInstance } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { setTokenSource } from './api.ts';

export const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
// Optional Clerk JWT template that adds an `aud` claim (staging.md: native tokens and azp).
const template = process.env.EXPO_PUBLIC_CLERK_JWT_TEMPLATE || undefined;
export { tokenCache };

let loading: Promise<void> | null = null;

// One load for the whole app; the provider's own guard does not see a load in flight.
export function loadClerk(): Promise<void> {
  if (!publishableKey) return Promise.resolve();
  const clerk = getClerkInstance({ publishableKey, tokenCache });
  if (clerk.loaded) return Promise.resolve();
  loading ??= clerk.load({ standardBrowser: false, experimental: { runtimeEnvironment: 'headless' } }).finally(() => { loading = null; });
  return loading;
}

export async function sessionToken(): Promise<string | null> {
  if (!publishableKey) return null;
  try {
    await loadClerk();
    const clerk = getClerkInstance({ publishableKey, tokenCache });
    return (await clerk.session?.getToken(template ? { template } : undefined)) ?? null;
  } catch {
    return null;
  }
}

setTokenSource(sessionToken);
