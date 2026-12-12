// The only file that knows the identity provider. Swapping Clerk for Zitadel, Keycloak or
// Better Auth means rewriting this file: api.ts only sees a token source, and the server
// maps (issuer, subject) to our own user ids. In development with no publishable key the app
// renders as before and api.ts uses fixture headers.
import { ClerkFailed, ClerkProvider, RedirectToSignIn, Show, useAuth } from '@clerk/react';
import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { loadMemberships, setTokenSource, type Membership } from './api.ts';
import { useLang } from './lang.tsx';
import { ClaimForm } from './claim.tsx';
import type { CrewKey } from '../../../packages/i18n/src/crew.ts';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;

// The signed-in user's schools for this app's role and the acting school. null in development.
type Schools = { memberships: Membership[]; school: string; setSchool: (school: string) => void; reload: (preferSchool?: string) => void };
const SchoolsContext = createContext<Schools | null>(null);
export const useMemberships = () => useContext(SchoolsContext)?.memberships ?? null;
export const useActiveSchool = () => useContext(SchoolsContext)?.school ?? null;
// Load the memberships again (after an invite added a school), opening preferSchool if given.
export const useReloadSchools = () => useContext(SchoolsContext)?.reload ?? null;

function Notice({ text, onRetry }: { text: CrewKey; onRetry?: () => void }) {
  const { t } = useLang();
  return (
    <main role="alert" style={{ fontFamily: 'system-ui, sans-serif', padding: 32, maxWidth: 520 }}>
      <p>{t(text)}</p>
      {onRetry && <button onClick={onRetry}>{t('action.tryAgain')}</button>}
    </main>
  );
}

function TokenBridge({ children }: { children: ReactNode }) {
  const { getToken, isLoaded, userId } = useAuth();
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [school, setSchool] = useState('');
  const prefer = useRef<string | undefined>(undefined);
  // getToken may not be referentially stable; read it through a ref so the effect runs per user.
  const tokenRef = useRef(getToken);
  tokenRef.current = getToken;
  useEffect(() => {
    if (!isLoaded) return;
    let live = true;
    // Clerk refreshes short-lived session tokens itself; ask for a fresh one per request.
    setTokenSource(() => tokenRef.current());
    setMemberships(null);
    setFailed(false);
    loadMemberships().then(
      list => {
        if (!live) return;
        setMemberships(list);
        const wanted = prefer.current;
        setSchool(wanted && list.some(m => m.schoolId === wanted) ? wanted : list[0]?.schoolId ?? '');
      },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [isLoaded, userId, attempt]);
  if (failed) return <Notice text="gate.loadFailed" onRetry={() => setAttempt(n => n + 1)} />;
  if (!memberships) return null;
  // Not linked yet: enter the invite code from the school office, then load the schools again.
  if (memberships.length === 0) {
    return <main style={{ fontFamily: 'system-ui, sans-serif', padding: 32 }}><ClaimForm onClaimed={result => { prefer.current = result.schoolId; setAttempt(n => n + 1); }} /></main>;
  }
  // Keyed on the school: switching remounts the app, so no data from the previous school stays on screen.
  return (
    <SchoolsContext.Provider value={{ memberships, school, setSchool, reload: preferSchool => { prefer.current = preferSchool; setAttempt(n => n + 1); } }}>
      <Fragment key={school}>{children}</Fragment>
    </SchoolsContext.Provider>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  if (!publishableKey) {
    if (import.meta.env.DEV) return <>{children}</>;
    // A production build without sign-in configured must not pretend to work.
    return <Notice text="gate.notConfigured" />;
  }
  return (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkFailed><Notice text="gate.unavailable" /></ClerkFailed>
      <Show when="signed-in"><TokenBridge>{children}</TokenBridge></Show>
      <Show when="signed-out"><RedirectToSignIn /></Show>
    </ClerkProvider>
  );
}

// Shown only when the user belongs to more than one school.
export function SchoolPicker() {
  const schools = useContext(SchoolsContext);
  const { t } = useLang();
  if (!schools || schools.memberships.length < 2) return null;
  return (
    <label>{t('school.label')}{' '}
      <select value={schools.school} onChange={e => schools.setSchool(e.target.value)}>
        {schools.memberships.map(m => <option key={m.schoolId} value={m.schoolId}>{m.schoolId}</option>)}
      </select>
    </label>
  );
}
