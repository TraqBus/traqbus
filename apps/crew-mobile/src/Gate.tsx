// Who is using the app: Clerk sign-in, then the school memberships from the API, then the invite
// code if there are none (ADR 0014). A trip already running is never held up by this: Clerk may
// not load without signal, so the trip's saved school and crew id carry the screen until it does,
// and the background task keeps uploading with the stored session.
import { ClerkProvider, useAuth } from '@clerk/expo';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { api, crewSession } from './api.ts';
import { publishableKey, tokenCache } from './auth.ts';
import { ClaimScreen } from './ClaimScreen.tsx';
import { useLang } from './lang.tsx';
import { SignInScreen } from './SignInScreen.tsx';
import { loadActiveTrip, type ActiveTrip } from './store.ts';
import { color, radius, space, type } from './theme.ts';
import { Button, ui } from './ui.tsx';

export type Identity = { school: string; user: string };
type Render = (identity: Identity, onSignOut?: () => void) => ReactNode;

const Waiting = () => <ActivityIndicator color={color.accent} style={{ marginTop: space(6) }} />;

export function Gate({ render }: { render: Render }) {
  const { t } = useLang();
  const [trip, setTrip] = useState<ActiveTrip | null | undefined>(undefined);
  useEffect(() => { void loadActiveTrip().then(setTrip, () => setTrip(null)); }, []);
  if (!publishableKey) return <Text accessibilityRole="alert" style={[ui.error, { margin: space(3) }]}>{t('gate.notConfigured')}</Text>;
  if (trip === undefined) return <Waiting />;
  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <Signed trip={trip} render={render} />
    </ClerkProvider>
  );
}

function Signed({ trip, render }: { trip: ActiveTrip | null; render: Render }) {
  const { t } = useLang();
  const { isLoaded, isSignedIn, userId, signOut } = useAuth();
  const [schools, setSchools] = useState<string[] | 'failed' | null>(null);
  const [school, setSchool] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [prefer, setPrefer] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!isSignedIn || !userId) return;
    let live = true;
    setSchools(null);
    api.memberships(crewSession('', userId)).then(list => {
      if (!live) return;
      const ids = list.filter(m => m.role === 'crew').map(m => m.schoolId);
      setSchools(ids);
      setSchool(current => (prefer && ids.includes(prefer) ? prefer : ids.includes(current) ? current : ids[0] ?? ''));
    }, () => { if (live) setSchools('failed'); });
    return () => { live = false; };
  }, [isSignedIn, userId, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Until the sign-in and schools are known, a running trip keeps its screen.
  const holding = trip ? render({ school: trip.school, user: trip.user }) : <Waiting />;
  if (!isLoaded) return holding;
  if (!isSignedIn || !userId) return <SignInScreen />;
  if (schools === null) return holding;
  const out = () => { setSchools(null); setSchool(''); void signOut(); };
  if (schools === 'failed') {
    return trip ? holding : (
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
  return (
    <View style={{ flex: 1 }}>
      {schools.length > 1 && (
        <ScrollView horizontal accessibilityRole="radiogroup" accessibilityLabel={t('school.label')} style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: space(1), paddingHorizontal: space(3), paddingVertical: space(1) }}>
          {schools.map(id => (
            <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected: id === school }} onPress={() => setSchool(id)}
              style={{ minHeight: 44, paddingHorizontal: space(2), justifyContent: 'center', borderRadius: radius.pill, backgroundColor: id === school ? color.accent : color.raised }}>
              <Text style={{ color: id === school ? color.accentText : color.text, fontSize: type.small, fontWeight: '700' }}>{id}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View key={school} style={{ flex: 1 }}>{render({ school, user: userId }, out)}</View>
    </View>
  );
}
