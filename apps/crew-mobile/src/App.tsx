import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Linking, Pressable, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TripRow } from '../../../packages/api-client/src/index.ts';
import { ApiError } from '../../../packages/api-client/src/index.ts';
import { api, crewSession } from './api.ts';
import { ago } from './points.ts';
import { Boarding } from './Boarding.tsx';
import { stillOnBusText } from '../../../packages/api-client/src/boarding.ts';
import { loadActiveTrip, saveActiveTrip, type ActiveTrip } from './store.ts';
import { captureFor, ensurePermissions, flush, serial, startTracking, stopTracking, type PermissionState } from './tracking.ts';
import { color, radius, space, type } from './theme.ts';

const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in device time zone

function message(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Please sign in again.';
    const body = error.body as { error?: string } | null;
    return body?.error ?? `Request failed (${error.status})`;
  }
  return 'No connection. Check mobile data and try again.';
}

function Button({ label, onPress, tone = 'accent', busy = false }: { label: string; onPress: () => void; tone?: 'accent' | 'danger' | 'quiet'; busy?: boolean }) {
  const bg = tone === 'accent' ? color.accent : tone === 'danger' ? color.danger : color.raised;
  const fg = tone === 'accent' ? color.accentText : color.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: pressed || busy ? 0.75 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

function Pulse() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1600, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={styles.pulseWrap}>
      <Animated.View style={[styles.pulseRing, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }]} />
      <View style={styles.pulseDot} />
    </View>
  );
}

function ActiveTripView({ trip, onEnded }: { trip: ActiveTrip; onEnded: () => void }) {
  const [pending, setPending] = useState(0);
  const [lastSentAt, setLastSentAt] = useState<number | null>(trip.lastSentAt);
  const [authRequired, setAuthRequired] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const tick = setInterval(async () => {
      setNow(Date.now());
      setPending(await captureFor(trip).pending());
      const saved = await loadActiveTrip();
      setLastSentAt(saved?.lastSentAt ?? null);
      setAuthRequired(saved?.authRequired ?? false);
    }, 1000);
    return () => clearInterval(tick);
  }, [trip]);

  const onBus = useRef<string[]>([]);
  const end = () => Alert.alert('End this trip?', stillOnBusText(onBus.current) ?? 'Parents will see the trip as completed.', [
    { text: 'Keep tracking', style: 'cancel' },
    { text: 'End trip', style: 'destructive', onPress: async () => {
      setBusy(true);
      try {
        const session = crewSession(trip.school, trip.user);
        const finalSequence = await serial(() => captureFor(trip).finalSequence(fix => api.recordFix(session, trip.tripId, trip.captureSession, fix).then(() => undefined)));
        await api.endTrip(session, trip.tripId, trip.captureSession, finalSequence);
        await stopTracking();
        await serial(() => saveActiveTrip(null));
        onEnded();
      } catch (error) {
        Alert.alert('Could not end the trip yet', error instanceof Error && /waiting to upload/.test(error.message)
          ? 'Some locations are still uploading. Tracking continues; try again once you have a connection.' : message(error));
      } finally {
        setBusy(false);
      }
    } },
  ]);

  const stale = lastSentAt === null || now - lastSentAt > 30_000;
  return (
    <ScrollView contentContainerStyle={styles.activeScroll}>
      <Pulse />
      <Text style={styles.hero}>Trip in progress</Text>
      <Text style={styles.muted}>Parents can see the bus live.</Text>
      {authRequired && <Text accessibilityRole="alert" style={[styles.error, { textAlign: 'center' }]}>Uploads are paused: please sign in again. Locations are kept on the phone.</Text>}
      <View style={styles.stats}>
        <View style={styles.stat}><Text style={styles.statLabel}>Last upload</Text>
          <Text style={[styles.statValue, stale && { color: color.warn }]}>{ago(lastSentAt, now)}</Text></View>
        <View style={styles.stat}><Text style={styles.statLabel}>Waiting to upload</Text>
          <Text style={[styles.statValue, pending > 0 && { color: color.warn }]}>{pending}</Text></View>
      </View>
      {pending > 0 && <Button tone="quiet" label="Retry upload now" onPress={() => void flush(trip)} />}
      <Boarding trip={trip} onBusRolls={rolls => { onBus.current = rolls; }} />
      <View style={{ height: space(2) }} />
      <Button tone="danger" label="End trip" busy={busy} onPress={end} />
    </ScrollView>
  );
}

export default function App() {
  const [school, setSchool] = useState('school-a');
  const [user, setUser] = useState('crew-a');
  const [trips, setTrips] = useState<TripRow[] | null>(null);
  const [active, setActive] = useState<ActiveTrip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [permission, setPermission] = useState<PermissionState | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTrips(await api.listTrips(crewSession(school, user), today()));
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [school, user]);

  // Resume after the app was killed or the phone rebooted: Android drops the location task, so
  // restart it whenever a trip is still active.
  useEffect(() => {
    void loadActiveTrip().then(async trip => {
      setActive(trip);
      if (trip) await startTracking().catch(() => setPermission('denied'));
    });
  }, []);
  useEffect(() => { if (!active) void refresh(); }, [active, refresh]);

  const start = async (tripId: string) => {
    setStarting(tripId);
    setError(null);
    try {
      await new Promise<void>(resolve => Alert.alert('Location while the screen is off',
        'To keep parents updated when the phone is locked, choose "Allow all the time" on the next screen.',
        [{ text: 'Continue', onPress: () => resolve() }], { cancelable: false }));
      const granted = await ensurePermissions();
      setPermission(granted);
      if (granted === 'denied') return;
      const { captureSession } = await api.startTrip(crewSession(school, user), tripId);
      const trip: ActiveTrip = { tripId, captureSession, school, user, lastCapturedAt: 0, lastSentAt: null };
      await saveActiveTrip(trip);
      await startTracking();
      setActive(trip);
    } catch (e) {
      setError(message(e));
    } finally {
      setStarting(null);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Text style={styles.brand}>Traqbus <Text style={{ color: color.accent }}>Crew</Text></Text>
        {__DEV__ && !active && (
          <View style={styles.devRow}>
            <TextInput style={styles.input} value={school} onChangeText={setSchool} placeholder="school" placeholderTextColor={color.muted} autoCapitalize="none" accessibilityLabel="School" />
            <TextInput style={styles.input} value={user} onChangeText={setUser} placeholder="user" placeholderTextColor={color.muted} autoCapitalize="none" accessibilityLabel="User" />
          </View>
        )}
      </View>
      {permission && permission !== 'granted' && (
        <Pressable style={styles.banner} onPress={() => void Linking.openSettings()} accessibilityRole="button">
          <Text style={styles.bannerText}>{permission === 'denied'
            ? 'Location is off for Traqbus. Tap to allow it in Settings.'
            : 'Set location to "Allow all the time" so tracking continues with the screen off. Tap to open Settings.'}</Text>
        </Pressable>
      )}
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {active ? <ActiveTripView trip={active} onEnded={() => setActive(null)} /> : (
        <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={color.accent} />}>
          <Text style={styles.title}>Today's trips</Text>
          {trips === null && loading && <ActivityIndicator color={color.accent} style={{ marginTop: space(4) }} />}
          {trips?.length === 0 && <Text style={styles.muted}>No trips assigned to you today. Pull down to refresh.</Text>}
          {trips?.map(trip => (
            <View key={trip.tripId} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{trip.studentIds.length} students</Text>
                <Text style={styles.muted}>{trip.status === 'completed' ? 'Completed' : trip.status === 'active' ? 'In progress' : 'Scheduled'}</Text>
              </View>
              {trip.status !== 'completed' && (
                <View style={{ width: 150 }}>
                  <Button label={trip.status === 'active' ? 'Resume' : 'Start trip'} busy={starting === trip.tripId} onPress={() => void start(trip.tripId)} />
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: { paddingHorizontal: space(3), paddingTop: space(3), paddingBottom: space(1) },
  brand: { color: color.text, fontSize: type.title, fontWeight: '800', letterSpacing: 0.3 },
  devRow: { flexDirection: 'row', gap: space(1), marginTop: space(2) },
  input: { flex: 1, backgroundColor: color.surface, color: color.text, borderRadius: radius.md, paddingHorizontal: space(2), height: 44, borderWidth: 1, borderColor: color.line },
  list: { padding: space(3), gap: space(2) },
  title: { color: color.text, fontSize: type.title, fontWeight: '700', marginBottom: space(1) },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: color.surface, borderRadius: radius.lg, padding: space(2.5), borderWidth: 1, borderColor: color.line, gap: space(2) },
  cardTitle: { color: color.text, fontSize: type.body, fontWeight: '700' },
  muted: { color: color.muted, fontSize: type.small, marginTop: 2 },
  button: { minHeight: 56, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(3) },
  buttonText: { fontSize: type.body, fontWeight: '800' },
  error: { color: color.danger, marginHorizontal: space(3), marginTop: space(1), fontSize: type.small },
  banner: { backgroundColor: '#2A2111', borderColor: color.warn, borderWidth: 1, borderRadius: radius.md, marginHorizontal: space(3), marginTop: space(1), padding: space(2) },
  bannerText: { color: color.warn, fontSize: type.small, fontWeight: '600' },
  activeScroll: { padding: space(3), gap: space(1.5), paddingBottom: space(6) },
  hero: { color: color.text, fontSize: type.hero, fontWeight: '800', textAlign: 'center', marginTop: space(3) },
  stats: { flexDirection: 'row', gap: space(1.5), marginVertical: space(3) },
  stat: { flex: 1, backgroundColor: color.surface, borderRadius: radius.lg, padding: space(2), borderWidth: 1, borderColor: color.line },
  statLabel: { color: color.muted, fontSize: type.small },
  statValue: { color: color.text, fontSize: type.title, fontWeight: '800', marginTop: 4 },
  pulseWrap: { alignSelf: 'center', width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  pulseRing: { position: 'absolute', width: 40, height: 40, borderRadius: 20, backgroundColor: color.accent },
  pulseDot: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.accent },
});
