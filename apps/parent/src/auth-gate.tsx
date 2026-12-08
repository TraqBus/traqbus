// The only file that knows the identity provider. Swapping Clerk for Zitadel, Keycloak or
// Better Auth means rewriting this file: api.ts only sees a token source, and the server
// maps (issuer, subject) to our own user ids. With no publishable key (development), the app
// renders as before and api.ts uses fixture headers.
import { ClerkProvider, RedirectToSignIn, SignedIn, SignedOut, useAuth } from '@clerk/clerk-react';
import { useEffect, useState, type ReactNode } from 'react';
import { setTokenSource } from './api.ts';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;

function TokenBridge({ children }: { children: ReactNode }) {
  const { getToken, isLoaded } = useAuth();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!isLoaded) return;
    // Clerk refreshes short-lived session tokens itself; ask for a fresh one per request.
    setTokenSource(() => getToken());
    setReady(true);
  }, [getToken, isLoaded]);
  return ready ? <>{children}</> : null;
}

export function AuthGate({ children }: { children: ReactNode }) {
  if (!publishableKey) return <>{children}</>;
  return (
    <ClerkProvider publishableKey={publishableKey}>
      <SignedIn><TokenBridge>{children}</TokenBridge></SignedIn>
      <SignedOut><RedirectToSignIn /></SignedOut>
    </ClerkProvider>
  );
}
