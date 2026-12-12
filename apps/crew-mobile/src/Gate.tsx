// Who is using the app: Clerk sign-in, then the school memberships from the API, then the invite
// code if there are none (ADR 0014). A trip already running is never held up by this: Clerk may
// not load without signal, so the trip's saved school and crew id carry the screen until it does,
// and the background task is meant to keep uploading with the stored session (not yet verified
// on a device; see releases/sellable-pilot.md).
import { ClerkProvider, useAuth } from '@clerk/expo';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { api, crewSession } from './api.ts';
import { loadClerk, publishableKey, tokenCache } from './auth.ts';
import { ClaimScreen } from './ClaimScreen.tsx';
import { useLang } from './lang.tsx';
import { SignInScreen } from './SignInScreen.tsx';
import { loadActiveTrip, type ActiveTrip } from './store.ts';
import { color, radius, space, type } from './theme.ts';
import { Button, ui } from './ui.tsx';

export type Identity = { school: string; user: string };
type Render = (identity: Identity, onSignOut?: () => void) => ReactNode;

const Waiting = () => <ActivityIndicator color={color.accent} style={{ marginTop: space(6) }} />;

// Clerk may wait on the network; past this the provider mounts anyway (a second load is then
// possible, but only on a phone that has been offline this long).
const LOAD_WAIT_MS = 15_000;

export function Gate({ render }: { render: Render }) {
  const { t } = useLang();
  const [trip, setTrip] = useState<ActiveTrip | null | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { void loadActiveTrip().then(setTrip, () => setTrip(null)); }, []);
  useEffect(() => {
    const done = () => setLoaded(true);
    const timer = setTimeout(done, LOAD_WAIT_MS);
    void loadClerk().then(done, done);
    return () => clearTimeout(timer);
  }, []);
  if (!publishableKey) return <Text accessibilityRole="alert" style={[ui.error, { margin: space(3) }]}>{t('gate.notConfigured')}</Text>;
  if (trip === undefined) return <Waiting />;
  // A running trip shows at once, before Clerk is ready. ClerkProvider mounts only after the
  // shared load settles: its own guard does not see a load in flight.
  if (!loaded) return trip ? <Frame identity={{ school: trip.school, user: trip.user }} render={render} /> : <Waiting />;
  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <Signed trip={trip} render={render} />
    </ClerkProvider>
  );
}

// Same element tree in every state that shows the trip screen, so Home is not remounted
// (and tracking not restarted) as sign-in and schools arrive.
function Frame({ identity, render, onSignOut, top }: { identity: Identity; render: Render; onSignOut?: () => void; top?: ReactNode }) {
  return (
    <View style={{ flex: 1 }}>
      {top}
      <View key={identity.school} style={{ flex: 1 }}>{render(identity, onSignOut)}</View>
    </View>
  );
}

function Signed({ trip, render }: { trip: ActiveTrip | null; render: Render }) {
  const { t } = useLang();
  const { isLoaded, isSignedIn, userId, signOut } = useAuth();
  const [schools, setSchools] = useState<string[] | 'failed' | null>(null);
  const [school, setSchool] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [prefer, setPrefer] = useState<string | undefined>(undefined);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    if (!isSignedIn || !userId) return;
    let live = true;
    setSchools(null);
    setSigningIn(false);
    api.memberships(crewSession('', userId)).then(list => {
      if (!live) return;
      const ids = list.filter(m => m.role === 'crew').map(m => m.schoolId);
      setSchools(ids);
      // A running trip stays on its own school; a fresh claim opens the school it added.
      const first = [prefer, trip?.school].find(id => id && ids.includes(id));
      setSchool(current => first ?? (ids.includes(current) ? current : ids[0] ?? ''));
    }, () => { if (live) setSchools('failed'); });
    return () => { live = false; };
  }, [isSignedIn, userId, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const tripFrame = (top?: ReactNode) => (trip ? <Frame identity={{ school: trip.school, user: trip.user }} render={render} top={top} /> : null);
  if (!isLoaded) return tripFrame() ?? <Waiting />;
  if (!isSignedIn || !userId) {
    // Signed out (or Clerk could not reach its server) with a trip running: keep the trip
    // screen, End trip included, and offer sign-in on top of it.
    if (trip && !signingIn) {
      return tripFrame(<View style={{ paddingHorizontal: space(3), paddingTop: space(1) }}><Button label={t('signin.title')} onPress={() => setSigningIn(true)} /></View>);
    }
    return (
      <View style={{ flex: 1 }}>
        <SignInScreen />
        {trip && <View style={{ padding: space(3) }}><Button tone="quiet" label={t('signin.back')} onPress={() => setSigningIn(false)} /></View>}
      </View>
    );
  }
  const out = () => { setSchools(null); setSchool(''); void signOut(); };
  if (schools === null || (schools === 'failed' && trip)) return tripFrame() ?? <Waiting />;
  if (schools === 'failed') {
    return (
      <View style={ui.page}>
        <Text accessibilityRole="alert" style={ui.error}>{t('gate.loadFailed')}</Text>
        <Button label={t('action.retry')} onPress={() => setAttempt(n => n + 1)} />
        <Button tone="quiet" label={t('signin.out')} onPress={out} />
      </View>
    );
  }
  if (schools.length === 0) {
    return <ClaimScreen onClaimed={result => { setPrefer(result.schoolId); setAttempt(n => n + 1); }}
      footer={<View style={{ marginTop: space(4) }}><Button tone="quiet" label={t('signin.out')} onPress={out} /></View>} />;
  }
  const chips = schools.length > 1 ? (
    <ScrollView horizontal accessibilityRole="radiogroup" accessibilityLabel={t('school.label')} style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: space(1), paddingHorizontal: space(3), paddingVertical: space(1) }}>
      {schools.map(id => (
        <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected: id === school }} onPress={() => setSchool(id)}
          style={{ minHeight: 44, paddingHorizontal: space(2), justifyContent: 'center', borderRadius: radius.pill, backgroundColor: id === school ? color.accent : color.raised }}>
          <Text style={{ color: id === school ? color.accentText : color.text, fontSize: type.small, fontWeight: '700' }}>{id}</Text>
        </Pressable>
      ))}
    </ScrollView>
  ) : undefined;
  return <Frame identity={{ school, user: userId }} render={render} onSignOut={out} top={chips} />;
}
