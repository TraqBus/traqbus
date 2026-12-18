// Who is using the app: Clerk sign-in by phone, then the parent's school memberships from the
// API, then the invite code if there are none (ADR 0014). Follows the crew app's gate, without
// the running-trip handling.
import { ClerkProvider, useAuth } from '@clerk/expo';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, Text, View } from 'react-native';
import { api, guardianSession } from './api.ts';
import { loadClerk, publishableKey, tokenCache } from './auth.ts';
import { ClaimScreen } from './ClaimScreen.tsx';
import { useLang } from './lang.tsx';
import { unregisterPush } from './push.ts';
import { SignInScreen } from './SignInScreen.tsx';
import { color, radius, space, type } from './theme.ts';
import { Button, ui } from './ui.tsx';

export type Identity = { school: string; user: string };
export type Actions = { onSignOut: () => void; onAddChild: () => void };
type Render = (identity: Identity, actions: Actions) => ReactNode;

const Waiting = () => <ActivityIndicator color={color.accent} style={{ marginTop: space(6) }} />;
// Clerk may wait on the network; past this the provider mounts anyway.
const LOAD_WAIT_MS = 15_000;

export function Gate({ render }: { render: Render }) {
  const { t } = useLang();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const done = () => setLoaded(true);
    const timer = setTimeout(done, LOAD_WAIT_MS);
    void loadClerk().then(done, done);
    return () => clearTimeout(timer);
  }, []);
  let body: ReactNode;
  if (!publishableKey) body = <Text accessibilityRole="alert" style={[ui.error, { margin: space(3) }]}>{t('gate.notConfigured')}</Text>;
  else if (!loaded) body = <Waiting />;
  else body = <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}><Signed render={render} /></ClerkProvider>;
  return <SafeAreaView style={{ flex: 1, backgroundColor: color.bg }}>{body}</SafeAreaView>;
}

function Signed({ render }: { render: Render }) {
  const { t } = useLang();
  const { isLoaded, isSignedIn, userId, signOut } = useAuth();
  const [schools, setSchools] = useState<string[] | 'failed' | null>(null);
  const [school, setSchool] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [prefer, setPrefer] = useState<string | undefined>(undefined);
  const [outFailed, setOutFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!isSignedIn || !userId) return;
    let live = true;
    setSchools(null);
    api.memberships(guardianSession('', userId)).then(list => {
      if (!live) return;
      const ids = list.filter(m => m.role === 'guardian').map(m => m.schoolId);
      setSchools(ids);
      // A fresh claim opens the school it added.
      setSchool(current => (prefer && ids.includes(prefer) ? prefer : ids.includes(current) ? current : ids[0] ?? ''));
    }, () => { if (live) setSchools('failed'); });
    return () => { live = false; };
  }, [isSignedIn, userId, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isLoaded) return <Waiting />;
  if (!isSignedIn || !userId) return <SignInScreen />;
  // Remove this phone's push token while the session can still authenticate the call.
  const out = () => {
    setOutFailed(false);
    void unregisterPush().then(ok => {
      if (!ok) { setOutFailed(true); return; }
      setSchools(null); setSchool(''); setAdding(false); void signOut();
    });
  };
  const outButton = <View style={{ marginTop: space(4) }}><Button tone="quiet" label={t('signin.out')} onPress={out} />
    {outFailed && <Text accessibilityRole="alert" style={ui.error}>{t('signin.outFailed')}</Text>}</View>;
  if (schools === null) return <Waiting />;
  if (schools === 'failed') {
    return (
      <View style={ui.page}>
        <Text accessibilityRole="alert" style={ui.error}>{t('gate.loadFailed')}</Text>
        <Button label={t('action.retry')} onPress={() => setAttempt(n => n + 1)} />
        <Button tone="quiet" label={t('signin.out')} onPress={out} />
      </View>
    );
  }
  if (schools.length === 0 || adding) {
    const back = adding ? <View style={{ marginTop: space(4) }}><Button tone="quiet" label={t('action.back')} onPress={() => setAdding(false)} /></View> : outButton;
    return <ClaimScreen onClaimed={result => { setAdding(false); setPrefer(result.schoolId); setAttempt(n => n + 1); }} footer={back} />;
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
  ) : null;
  // Keyed by claim count too, so a child added in the same school shows up.
  return (
    <View style={{ flex: 1 }}>
      {outFailed && <Text accessibilityRole="alert" style={[ui.error, { paddingHorizontal: space(3) }]}>{t('signin.outFailed')}</Text>}
      {chips}
      <View key={`${school}:${attempt}`} style={{ flex: 1 }}>{render({ school, user: userId }, { onSignOut: out, onAddChild: () => setAdding(true) })}</View>
    </View>
  );
}
