// The only file that knows the identity provider. Swapping Clerk for Zitadel, Keycloak or
// Better Auth means rewriting this file: api.ts only sees a token source, and the server
// maps (issuer, subject) to our own user ids. In development with no publishable key the app
// renders as before and api.ts uses fixture headers.
import { ClerkFailed, ClerkProvider, RedirectToSignIn, Show, useAuth } from '@clerk/react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadMemberships, setTokenSource, type Membership } from './api.ts';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;

// The signed-in user's schools for this app's role. null in development (fixture identity).
const MembershipsContext = createContext<Membership[] | null>(null);
export const useMemberships = () => useContext(MembershipsContext);

function Notice({ text }: { text: string }) {
  return <main role="alert" style={{ fontFamily: 'system-ui, sans-serif', padding: 32, maxWidth: 520 }}><p>{text}</p></main>;
}

function TokenBridge({ children }: { children: ReactNode }) {
  const { getToken, isLoaded, userId } = useAuth();
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!isLoaded) return;
    // Clerk refreshes short-lived session tokens itself; ask for a fresh one per request.
    setTokenSource(() => getToken());
    setMemberships(null);
    setFailed(false);
    loadMemberships().then(setMemberships, () => setFailed(true));
  }, [getToken, isLoaded, userId]);
  if (failed) return <Notice text="We could not load your school. Check your connection and refresh." />;
  if (!memberships) return null;
  if (memberships.length === 0) return <Notice text="Your account is not linked to a school for this app yet. Ask your school office for an invitation." />;
  return <MembershipsContext.Provider value={memberships}>{children}</MembershipsContext.Provider>;
}

export function AuthGate({ children }: { children: ReactNode }) {
  if (!publishableKey) {
    if (import.meta.env.DEV) return <>{children}</>;
    // A production build without sign-in configured must not pretend to work.
    return <Notice text="Sign-in is not configured for this build." />;
  }
  return (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkFailed><Notice text="Sign-in is unavailable right now. Please try again shortly." /></ClerkFailed>
      <Show when="signed-in"><TokenBridge>{children}</TokenBridge></Show>
      <Show when="signed-out"><RedirectToSignIn /></Show>
    </ClerkProvider>
  );
}

// Shown only when the user belongs to more than one school.
export function SchoolPicker({ value, onChange }: { value: string; onChange: (school: string) => void }) {
  const memberships = useMemberships();
  if (!memberships || memberships.length < 2) return null;
  return (
    <label>School{' '}
      <select value={value} onChange={e => onChange(e.target.value)}>
        {memberships.map(m => <option key={m.schoolId} value={m.schoolId}>{m.schoolId}</option>)}
      </select>
    </label>
  );
}
