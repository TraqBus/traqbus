import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Animated, Linking, Pressable, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TripRow } from '../../../packages/api-client/src/index.ts';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { ApiError } from '../../../packages/api-client/src/index.ts';
import { api, crewSession, usesFixture } from './api.ts';
import { Gate, type Identity } from './Gate.tsx';
import { PanicBanner } from './PanicBanner.tsx';
import { askNotificationPermission } from './panicAlert.ts';
import { ago } from './points.ts';
import { Boarding } from './Boarding.tsx';
import { DelayReport } from './DelayReport.tsx';
import { stillOnBusText } from '../../../packages/api-client/src/boarding.ts';
import { LANGS } from '../../../packages/i18n/src/index.ts';
import type { CrewKey, CrewT } from '../../../packages/i18n/src/crew.ts';
import { LangProvider, useLang } from './lang.tsx';
import { loadActiveTrip, saveActiveTrip, type ActiveTrip } from './store.ts';
import { captureFor, endedElsewhere, ensurePermissions, flush, serial, startTracking, stopTracking, takeOfficeEndedNote, type PermissionState } from './tracking.ts';
import { color, radius, space, type } from './theme.ts';
import { Button } from './ui.tsx';
import { DutyCard, IssueReport, Sos, useDuty } from './Duty.tsx';


// Errors are kept as a key and translated when shown, so a language switch re-translates them.
// detail: the server's own reason (English), shown after the translated line in every language,
// because it often says what to do ("Trip is not active").
type Problem = { key: CrewKey; vars?: Record<string, string | number>; detail?: string };
function problem(error: unknown): Problem {
  if (error instanceof ApiError) {
    if (error.status === 401) return { key: 'error.signIn' };
    const detail = (error.body as { error?: unknown } | null)?.error;
    return { key: 'error.generic', vars: { status: error.status }, detail: typeof detail === 'string' ? detail : undefined };
  }
  return { key: 'error.offline' };
}
const shown = (t: CrewT, p: Problem) => t(p.key, p.vars) + (p.detail ? ` ${p.detail}` : '');
const message = (t: CrewT, error: unknown) => shown(t, problem(error));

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

function ActiveTripView({ trip, todayRow, onEnded }: { trip: ActiveTrip; todayRow?: TripRow; onEnded: () => void }) {
  const { t, lang } = useLang();
  const duty = useDuty(trip.school, trip.user);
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
      if (!saved) { onEnded(); return; } // ended in the background (the office ended it)
      setLastSentAt(saved?.lastSentAt ?? null);
      setAuthRequired(saved?.authRequired ?? false);
    }, 1000);
    return () => clearInterval(tick);
  }, [trip]); // eslint-disable-line react-hooks/exhaustive-deps
  // The trip list says it is over (the office ended it): stop here too.
  useEffect(() => {
    if (todayRow?.status === 'completed') void endedElsewhere(trip).then(onEnded);
  }, [todayRow?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const onBus = useRef<string[]>([]);
  const end = () => Alert.alert(t('end.title'), stillOnBusText(onBus.current, lang) ?? t('end.parentsSee'), [
    { text: t('end.keep'), style: 'cancel' },
    { text: t('trip.end'), style: 'destructive', onPress: async () => {
      setBusy(true);
      try {
        const session = crewSession(trip.school, trip.user);
        const finalSequence = await serial(() => captureFor(trip).finalSequence(fix => api.recordFix(session, trip.tripId, trip.captureSession, fix).then(() => undefined)));
        await api.endTrip(session, trip.tripId, trip.captureSession, finalSequence);
        await stopTracking();
        await serial(() => saveActiveTrip(null));
        onEnded();
      } catch (error) {
        Alert.alert(t('end.couldNot'), error instanceof Error && /waiting to upload/.test(error.message)
          ? t('end.uploading') : message(t, error));
      } finally {
        setBusy(false);
      }
    } },
  ]);

  const stale = lastSentAt === null || now - lastSentAt > 30_000;
  return (
    <ScrollView contentContainerStyle={styles.activeScroll}>
      <PanicBanner school={trip.school} user={trip.user} />
      <Sos school={trip.school} user={trip.user} tripId={trip.tripId} duty={duty.duty} />
      <Pulse />
      <Text style={styles.hero}>{t('active.hero')}</Text>
      <Text style={styles.muted}>{t('active.live')}</Text>
      {authRequired && <Text accessibilityRole="alert" style={[styles.error, { textAlign: 'center' }]}>{t('active.authPaused')}</Text>}
      <View style={styles.stats}>
        <View style={styles.stat}><Text style={styles.statLabel}>{t('active.lastUpload')}</Text>
          <Text style={[styles.statValue, stale && { color: color.warn }]}>{ago(lastSentAt, now, lang)}</Text></View>
        <View style={styles.stat}><Text style={styles.statLabel}>{t('active.waiting')}</Text>
          <Text style={[styles.statValue, pending > 0 && { color: color.warn }]}>{pending}</Text></View>
      </View>
      {pending > 0 && <Button tone="quiet" label={t('active.retryUpload')} onPress={() => void flush(trip)} />}
      {todayRow?.status === 'active' && <DelayReport school={trip.school} user={trip.user} tripId={trip.tripId} reported={todayRow.delay?.minutes} />}
      <IssueReport school={trip.school} user={trip.user} tripId={trip.tripId} />
      <Boarding trip={trip} onBusRolls={rolls => { onBus.current = rolls; }} />
      <DutyCard school={trip.school} user={trip.user} state={duty} trips={todayRow ? [todayRow] : []} />
      <View style={{ height: space(2) }} />
      <Button tone="danger" label={t('trip.end')} busy={busy} onPress={end} />
    </ScrollView>
  );
}

export default function App() {
  // A dev build without a Clerk key keeps the typed fixture identity; every other build signs in.
  return <LangProvider><Shell>{usesFixture ? <Home /> : <Gate render={(identity, onSignOut) => <Home identity={identity} onSignOut={onSignOut} />} />}</Shell></LangProvider>;
}

function Shell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useLang();
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Text style={styles.brand}>Traqbus <Text style={{ color: color.accent }}>Crew</Text></Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('lang.label')} style={styles.langRow}>
            {LANGS.map(l => (
              <Pressable key={l.code} accessibilityRole="radio" accessibilityState={{ selected: lang === l.code }} accessibilityLabel={l.name} accessibilityLanguage={l.code}
                onPress={() => setLang(l.code)} style={[styles.langChip, lang === l.code && styles.langChipOn]}>
                <Text style={[styles.langText, lang === l.code && styles.langTextOn]}>{l.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
      {children}
    </SafeAreaView>
  );
}

function Home({ identity, onSignOut }: { identity?: Identity; onSignOut?: () => void }) {
  const { t, lang } = useLang();
  const [school, setSchool] = useState(identity?.school ?? 'school-a');
  const [user, setUser] = useState(identity?.user ?? 'crew-a');
  const [trips, setTrips] = useState<TripRow[] | null>(null);
  const [active, setActive] = useState<ActiveTrip | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [permission, setPermission] = useState<PermissionState | null>(null);
  const [officeEnded, setOfficeEnded] = useState(false);
  const onEnded = async () => { setOfficeEnded(await takeOfficeEndedNote()); setActive(null); };

  const [serviceDate, setServiceDate] = useState(schoolToday);
  useEffect(() => {
    const timer = setInterval(() => setServiceDate(schoolToday()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const duty = useDuty(school, user);
  const lastLoad = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++lastLoad.current;
    setLoading(true);
    setError(null);
    try {
      const rows = await api.listTrips(crewSession(school, user), serviceDate);
      if (version === lastLoad.current) setTrips(rows);
    } catch (e) {
      if (version === lastLoad.current) setError(problem(e));
    } finally {
      if (version === lastLoad.current) setLoading(false);
    }
  }, [school, user, serviceDate]);

  // Resume after the app was killed or the phone rebooted: Android drops the location task, so
  // restart it whenever a trip is still active.
  useEffect(() => {
    void loadActiveTrip().then(async trip => {
      setActive(trip);
      if (!trip) setOfficeEnded(await takeOfficeEndedNote());
      if (trip) await startTracking(lang).catch(() => setPermission('denied'));
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTrips(null); void refresh(); }, [active, refresh]);

  const start = async (tripId: string) => {
    setStarting(tripId);
    setError(null);
    try {
      await new Promise<void>(resolve => Alert.alert(t('perm.title'), t('perm.body'),
        [{ text: t('action.continue'), onPress: () => resolve() }], { cancelable: false }));
      const granted = await ensurePermissions();
      setPermission(granted);
      if (granted === 'denied') return;
      const { captureSession } = await api.startTrip(crewSession(school, user), tripId);
      const trip: ActiveTrip = { tripId, captureSession, school, user, lastCapturedAt: 0, lastSentAt: null };
      await saveActiveTrip(trip);
      await startTracking(lang);
      void askNotificationPermission(lang);
      setOfficeEnded(false);
      setActive(trip);
    } catch (e) {
      setError(problem(e));
    } finally {
      setStarting(null);
    }
  };

  return (
    <View style={{ flex: 1 }}>
        {usesFixture && !active && (
          <View style={[styles.devRow, { paddingHorizontal: space(3) }]}>
            <TextInput style={styles.input} value={school} onChangeText={setSchool} placeholder="school" placeholderTextColor={color.muted} autoCapitalize="none" accessibilityLabel="School" />
            <TextInput style={styles.input} value={user} onChangeText={setUser} placeholder="user" placeholderTextColor={color.muted} autoCapitalize="none" accessibilityLabel="User" />
          </View>
        )}
      {permission && permission !== 'granted' && (
        <Pressable style={styles.banner} onPress={() => void Linking.openSettings()} accessibilityRole="button">
          <Text style={styles.bannerText}>{t(permission === 'denied' ? 'perm.denied' : 'perm.always')}</Text>
        </Pressable>
      )}
      {error && <Text accessibilityRole="alert" style={styles.error}>{shown(t, error)}</Text>}
      {active ? <ActiveTripView trip={active} todayRow={trips?.find(row => row.tripId === active.tripId)} onEnded={() => void onEnded()} /> : (
        <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={color.accent} />}>
          {officeEnded && <Text accessibilityRole="alert" style={styles.cancelled}>{t('trip.officeEnded')}</Text>}
          <Text style={styles.title}>{t('trips.today')}</Text>
          {trips === null && loading && <ActivityIndicator color={color.accent} style={{ marginTop: space(4) }} />}
          {trips?.length === 0 && <Text style={styles.muted}>{t('trips.noneToday')}</Text>}
          {trips?.map(trip => (
            <View key={trip.tripId} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{trip.routeName ? trip.routeName + ' · ' : ''}{t('trip.students', { n: trip.studentCount ?? trip.studentIds.length })}</Text>
                <Text style={styles.muted}>{t(`trip.${trip.status}`)}{trip.plannedStart ? `, ${trip.plannedStart}` : ''}{trip.vehicleRegistration ? `. ${t('duty.bus', { bus: trip.vehicleRegistration })}` : ''}</Text>
                {/* A cancelled trip cannot be started (ADR 0015); the server refuses it too. */}
                {trip.status === 'cancelled' && <Text style={styles.cancelled}>{t('trip.cancelledNote')}</Text>}
                {(trip.status === 'scheduled' || trip.status === 'active') && (
                  <View style={{ marginTop: space(1) }}>
                    <DelayReport school={school} user={user} tripId={trip.tripId} reported={trip.delay?.minutes ?? null} />
                    <View style={{ height: space(1) }} />
                    <IssueReport school={school} user={user} tripId={trip.tripId} />
                  </View>
                )}
              </View>
              {(trip.status === 'scheduled' || trip.status === 'active') && (
                <View style={{ width: 150 }}>
                  <Button label={t(trip.status === 'active' ? 'trip.resume' : 'trip.start')} busy={starting === trip.tripId} onPress={() => void start(trip.tripId)} />
                </View>
              )}
            </View>
          ))}
          <DutyCard school={school} user={user} state={duty} trips={trips ?? []} />
          {onSignOut && <View style={{ marginTop: space(4) }}><Button tone="quiet" label={t('signin.out')} onPress={onSignOut} /></View>}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: { paddingHorizontal: space(3), paddingTop: space(3), paddingBottom: space(1) },
  brandRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space(1) },
  langRow: { flexDirection: 'row', gap: space(1) },
  langChip: { minHeight: 44, paddingHorizontal: space(2), borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised },
  langChipOn: { backgroundColor: color.accent },
  langText: { color: color.text, fontSize: type.small, fontWeight: '700' },
  langTextOn: { color: color.accentText },
  brand: { color: color.text, fontSize: type.title, fontWeight: '800', letterSpacing: 0.3 },
  devRow: { flexDirection: 'row', gap: space(1), marginTop: space(2) },
  input: { flex: 1, backgroundColor: color.surface, color: color.text, borderRadius: radius.md, paddingHorizontal: space(2), height: 44, borderWidth: 1, borderColor: color.line },
  list: { padding: space(3), gap: space(2) },
  title: { color: color.text, fontSize: type.title, fontWeight: '700', marginBottom: space(1) },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: color.surface, borderRadius: radius.lg, padding: space(2.5), borderWidth: 1, borderColor: color.line, gap: space(2) },
  cardTitle: { color: color.text, fontSize: type.body, fontWeight: '700' },
  muted: { color: color.muted, fontSize: type.small, marginTop: 2 },
  cancelled: { color: color.danger, fontSize: type.small, fontWeight: '700', marginTop: 4 },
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
