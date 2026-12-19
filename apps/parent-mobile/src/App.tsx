import { Camera, Map, Marker } from '@maplibre/maplibre-react-native';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Pressable, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ApiError, studentName, type Snapshot, type Student } from '../../../packages/api-client/src/index.ts';
import { api, guardianSession, MAP_STYLE, usesFixture } from './api.ts';
import { Gate, type Actions, type Identity } from './Gate.tsx';
import { registerForPush, unregisterPush, type PushState } from './push.ts';
import { color, radius, space, type } from './theme.ts';
import { ageText, effectiveFreshness, FRESHNESS, pickTrip, pollInterval, routeFromNotification } from './view-model.ts';
import { attendanceLine, errorMsg, exceptionLines, languageAction, leadLabel, stopLine } from '../../../packages/api-client/src/present.ts';
import { LANGS, translator, type Lang, type Msg } from '../../../packages/i18n/src/index.ts';
import { LangProvider, useLang } from './lang.tsx';
import { Button } from './ui.tsx';
import { Complaints, History, Holidays, Messages, NotRiding, Transport } from './School.tsx';

// How early the bus-near alert comes. Chips save immediately; failure keeps the old choice.
function AlertLead({ school, user, onLanguage }: { school: string; user: string; onLanguage: (server: Lang | null) => void }) {
  const { t, lang } = useLang();
  const [prefs, setPrefs] = useState<{ leadMinutes: number; options: number[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setLoadFailed(false);
    api.getAlertPreferences(guardianSession(school, user)).then(p => { if (live) { setPrefs(p); onLanguage(p.language); } }, () => { if (live) setLoadFailed(true); });
    return () => { live = false; };
  }, [school, user, attempt]);
  if (loadFailed) {
    return (
      <View style={styles.row}>
        <Text accessibilityLiveRegion="polite" style={styles.muted}>{t('alert.unavailable')}</Text>
        <Pressable accessibilityRole="button" onPress={() => setAttempt(a => a + 1)} style={styles.chip}><Text style={styles.chipText}>{t('action.retry')}</Text></Pressable>
      </View>
    );
  }
  if (!prefs) return null;
  const choose = async (leadMinutes: number) => {
    setSaving(true); setFailed(false); setSaved(false);
    try { setPrefs(await api.setAlertPreferences(guardianSession(school, user), leadMinutes)); setSaved(true); } catch { setFailed(true); } finally { setSaving(false); }
  };
  return (
    <View style={{ gap: space(1) }}>
      <Text style={styles.muted}>{t('alert.prompt')}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('alert.prompt')} style={styles.chips}>
        {prefs.options.map(m => {
          const on = m === prefs.leadMinutes;
          return (
            <Pressable key={m} disabled={saving} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: saving }}
              accessibilityLabel={leadLabel(m, lang)} onPress={() => void choose(m)}
              style={[styles.chip, on && styles.chipOn]}>
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{leadLabel(m, lang)}</Text>
            </Pressable>
          );
        })}
      </View>
      {failed && <Text accessibilityRole="alert" style={styles.error}>{t('status.couldNotSave')}</Text>}
      {saved && <Text accessibilityLiveRegion="polite" style={styles.muted}>{t('status.saved')}</Text>}
    </View>
  );
}

const today = () => new Date().toLocaleDateString('en-CA');
const TONE = { live: color.accent, warn: color.warn, idle: color.muted } as const;
type Route = { studentId: string; tripId?: string };


function BusMarker({ tone }: { tone: string }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1800, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={styles.markerWrap}>
      <Animated.View style={[styles.markerRing, { backgroundColor: tone, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) }] }]} />
      <View style={[styles.markerDot, { backgroundColor: tone }]}><Text style={styles.markerGlyph}>B</Text></View>
    </View>
  );
}

// Ticks once a second on its own, so the map does not re-render every second.
function Age({ snapshot, fetchedAt, children }: { snapshot: Snapshot; fetchedAt: number; children: (age: string | null, now: number) => React.ReactNode }) {
  const [now, setNow] = useState(Date.now());
  const { lang } = useLang();
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  return <>{children(ageText(snapshot, fetchedAt, now, lang), now)}</>;
}

function TripScreen({ school, user, route, onBack }: { school: string; user: string; route: Route; onBack: () => void }) {
  const session = guardianSession(school, user);
  const { t, lang } = useLang();
  const [tripId, setTripId] = useState<string | null | undefined>(route.tripId);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  // Kept as a key and translated when shown, so switching language re-translates it.
  const [error, setError] = useState<Msg | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (route.tripId) return;
    setTripId(undefined);
    setError(null);
    api.listTrips(session, today()).then(
      trips => setTripId(pickTrip(trips, route.studentId)?.tripId ?? null),
      e => { setError(errorMsg(e)); setTripId(null); if (e instanceof ApiError && e.status === 401) setSignedOut(true); });
  }, [route.studentId, route.tripId, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tripId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = AppState.currentState === 'active';
    // Each (re)start bumps the generation; a tick from an older generation never reschedules,
    // so backgrounding mid-request cannot leave two polling loops running.
    let generation = 0;
    const tick = async (mine: number) => {
      if (mine !== generation || !active) return;
      let next = 5000;
      try {
        const snap = await api.getSnapshot(session, tripId, route.studentId);
        if (mine !== generation) return;
        setSnapshot(snap);
        setFetchedAt(Date.now());
        setError(null);
        next = pollInterval(snap);
      } catch (e) {
        if (mine !== generation) return;
        setError(errorMsg(e, true));
        if (e instanceof ApiError && e.status === 401) { setSignedOut(true); return; } // no point retrying
        if (e instanceof ApiError && (e.status === 403 || e.status === 404)) { setUnavailable(true); return; }
      }
      if (next > 0 && mine === generation && active) timer = setTimeout(() => void tick(mine), next);
    };
    void tick(generation);
    // No polling in the background; resume immediately when the parent comes back.
    const sub = AppState.addEventListener('change', state => {
      const wasActive = active;
      active = state === 'active';
      clearTimeout(timer);
      generation++;
      if (active && !wasActive) void tick(generation);
    });
    const clock = setInterval(() => setNow(Date.now()), 5000); // only for client-side staleness
    return () => { generation = -1; clearTimeout(timer); clearInterval(clock); sub.remove(); };
  }, [tripId, route.studentId, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const freshness = snapshot ? effectiveFreshness(snapshot, fetchedAt, now) : null;
  const f = freshness ? FRESHNESS[freshness] : null;
  const tone = f ? TONE[f.tone] : color.muted;
  const point = snapshot?.latest && snapshot.freshness !== 'completed' ? snapshot.latest : null;
  return (
    <View style={styles.screen}>
      {point ? (
        <Map style={StyleSheet.absoluteFill} mapStyle={MAP_STYLE} attribution accessibilityLabel={t('map.label')}>
          <Camera center={[point.longitude, point.latitude]} zoom={15} duration={900} easing="ease" />
          <Marker lngLat={[point.longitude, point.latitude]} anchor="center">
            <View accessible accessibilityLabel={t('trip.busLocation', { status: f ? t(f.label) : '' })}><BusMarker tone={tone} /></View>
          </Marker>
        </Map>
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.mapEmpty]}>
          {!signedOut && !unavailable && !error && (tripId === undefined || (tripId && !snapshot)) ? <ActivityIndicator color={color.accent} /> : (
            <Text style={styles.emptyText}>{signedOut ? t('error.signIn') : unavailable ? t('trip.unavailable') : error && (tripId === null || !snapshot) ? t(error.key, error.vars) : tripId === null ? t('trip.none') : f ? t(f.label) : null}</Text>
          )}
        </View>
      )}
      <SafeAreaView pointerEvents="box-none" style={styles.overlay}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('action.back')} onPress={onBack} style={styles.back}><Text style={styles.backText}>{t('action.back')}</Text></Pressable>
      </SafeAreaView>
      <View style={styles.sheet}>
        <View style={styles.sheetHandle} />
        {/* A cancelled trip, or one running late (ADR 0015). */}
        {snapshot && exceptionLines(snapshot, lang) && (
          <View accessibilityLiveRegion="polite" style={[styles.exception, { borderColor: snapshot.status === 'cancelled' ? color.danger : color.warn }]}>
            <Text style={[styles.status, { color: snapshot.status === 'cancelled' ? color.danger : color.warn }]}>{exceptionLines(snapshot, lang)!.title}</Text>
            <Text style={styles.muted}>{exceptionLines(snapshot, lang)!.detail}</Text>
          </View>
        )}
        {f && snapshot?.status !== 'cancelled' && (
          <View style={styles.row}>
            <View style={[styles.dot, { backgroundColor: tone }]} />
            <Text accessibilityLiveRegion="polite" style={[styles.status, { color: tone }]}>{t(f.label)}</Text>
          </View>
        )}
        {snapshot && attendanceLine(snapshot, lang) && <Text accessibilityLiveRegion="polite" style={styles.stop}>{attendanceLine(snapshot, lang)}</Text>}
        {snapshot && <Age snapshot={snapshot} fetchedAt={fetchedAt}>{(_, now) => {
          const line = stopLine(snapshot, fetchedAt, now, lang);
          return line ? <Text accessibilityLiveRegion="polite" style={styles.stop}>{line}</Text> : null;
        }}</Age>}
        {snapshot && snapshot.status !== 'cancelled' && <Age snapshot={snapshot} fetchedAt={fetchedAt}>{age => <Text style={styles.muted}>{age ?? (snapshot.status === 'completed' ? t('trip.finished') : t('trip.notifyStart'))}</Text>}</Age>}
        {freshness === 'stale' && <Text style={[styles.muted, { color: color.warn }]}>{t('trip.stale')}</Text>}
        {point && <Text style={styles.source}>{t(point.source === 'device' ? 'source.device' : 'source.phone')}</Text>}
        {error && <Text accessibilityRole="alert" style={styles.error}>{t(error.key, error.vars)}</Text>}
        {error && (tripId === null || !snapshot) && !signedOut && !unavailable && (
          <Pressable accessibilityRole="button" onPress={() => { setError(null); setAttempt(a => a + 1); }} style={styles.retry}><Text style={styles.backText}>{t('action.tryAgain')}</Text></Pressable>
        )}
      </View>
    </View>
  );
}

export default function App() {
  // A dev build without a Clerk key keeps the typed fixture identity; every other build signs in.
  return <LangProvider>{usesFixture ? <Home /> : <Gate render={(identity, actions) => <Home identity={identity} actions={actions} />} />}</LangProvider>;
}

function Home({ identity, actions }: { identity?: Identity; actions?: Actions }) {
  const { t, lang, chosen, unsyncedFor, setLang, adopt, synced } = useLang();
  // Asked once, in both languages, when the parent has never chosen (#117).
  const [askLang, setAskLang] = useState(false);
  const latest = useRef({ lang, chosen, unsyncedFor });
  latest.current = { lang, chosen, unsyncedFor };
  const [school, setSchool] = useState(identity?.school ?? 'school-a');
  const [user, setUser] = useState(identity?.user ?? 'guardian-a1');
  const [students, setStudents] = useState<Student[] | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [loading, setLoading] = useState(false);
  // Kept as a key and translated when shown, so switching language re-translates it.
  const [error, setError] = useState<Msg | null>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [version, setVersion] = useState(0); // a pull to refresh reads the school's sections again too

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStudents(await api.listStudents(guardianSession(school, user)));
    } catch (e) {
      setError(errorMsg(e));
    } finally {
      setLoading(false);
    }
  }, [school, user]);

  // Saved locally either way; a failed save stays marked and is sent again on the next load.
  const upload = (l: Lang) => void api.setLanguage(guardianSession(school, user), l).then(() => synced(l), () => {});
  const chooseLang = (next: Lang) => {
    setLang(next, `${school}/${user}`);
    setAskLang(false);
    upload(next);
  };
  const onServerLanguage = (server: Lang | null) => {
    const { lang: here, chosen: chosenHere, unsyncedFor: pendingFor } = latest.current;
    // A choice still waiting to be saved counts only for the account it was made under.
    const action = languageAction(server, chosenHere, pendingFor === `${school}/${user}`);
    if (action === 'adopt' && server) adopt(server);
    else if (action === 'upload') upload(here);
    else if (action === 'ask') setAskLang(true);
  };

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let current = true;
    void registerForPush(guardianSession(school, user)).then(state => { if (current) setPush(state); });
    return () => { current = false; void unregisterPush(); };
  }, [school, user]);

  // Tapping "Bus has started" opens that trip directly, including from a cold start.
  useEffect(() => {
    // A message or a complaint reply has no trip: go to the home screen, which shows it.
    const open = (data: unknown) => { const r = routeFromNotification(data); setRoute(r); if (!r) setVersion(v => v + 1); };
    // Clear after handling so an old tap does not reopen the trip on a later cold start.
    void Notifications.getLastNotificationResponseAsync().then(r => {
      if (!r) return;
      open(r.notification.request.content.data);
      void Notifications.clearLastNotificationResponseAsync();
    });
    const sub = Notifications.addNotificationResponseReceivedListener(r => open(r.notification.request.content.data));
    return () => sub.remove();
  }, []);

  if (route) return <><StatusBar style="light" /><TripScreen key={`${route.tripId ?? ''}:${route.studentId}`} school={school} user={user} route={route} onBack={() => setRoute(null)} /></>;
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { setVersion(v => v + 1); void load(); }} tintColor={color.accent} />}>
        <View style={styles.brandRow}>
          <Text style={styles.brand}>Traqbus</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('lang.label')} style={styles.chips}>
            {LANGS.map(l => (
              <Pressable key={l.code} accessibilityRole="radio" accessibilityState={{ selected: lang === l.code }} accessibilityLabel={l.name} accessibilityLanguage={l.code}
                onPress={() => chooseLang(l.code)} style={[styles.chip, lang === l.code && styles.chipOn]}>
                <Text style={[styles.chipText, lang === l.code && styles.chipTextOn]}>{l.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {usesFixture && (
          <View style={styles.devRow}>
            <TextInput style={styles.input} value={school} onChangeText={setSchool} autoCapitalize="none" accessibilityLabel="School" />
            <TextInput style={styles.input} value={user} onChangeText={setUser} autoCapitalize="none" accessibilityLabel="User" />
          </View>
        )}
        {push === 'denied' && <Text style={styles.notice}>{t('push.off')}</Text>}
        {error && <Text accessibilityRole="alert" style={styles.error}>{t(error.key, error.vars)}</Text>}
        {askLang && (
          <View accessibilityRole="alert" style={styles.askCard}>
            {LANGS.map(l => <Text key={l.code} accessibilityLanguage={l.code} style={styles.cardTitle}>{translator(l.code)('lang.ask')}</Text>)}
            <View style={styles.chips}>
              {LANGS.map(l => (
                <Pressable key={l.code} accessibilityRole="button" accessibilityLanguage={l.code} onPress={() => chooseLang(l.code)} style={[styles.chip, styles.askChoice]}>
                  <Text style={styles.chipText}>{l.name}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
        <AlertLead school={school} user={user} onLanguage={onServerLanguage} />
        <Text style={styles.title}>{t('children.title')}</Text>
        {students === null && loading && <ActivityIndicator color={color.accent} />}
        {students?.length === 0 && <Text style={styles.muted}>{t('children.none')}</Text>}
        {students?.map(s => { const label = studentName(s) ?? t('child.roll', { roll: s.rosterNumber }); return (
          <Pressable key={s.studentId} accessibilityRole="button" accessibilityLabel={`${label}. ${t('child.tap')}`}
            onPress={() => setRoute({ studentId: s.studentId })}
            style={({ pressed }) => [styles.card, { transform: [{ scale: pressed ? 0.98 : 1 }], opacity: pressed ? 0.85 : 1 }]}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{(s.name ?? s.rosterNumber).slice(0, 2)}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{label}</Text>
              <Text style={styles.muted}>{t('child.tap')}</Text>
            </View>
            <Text style={styles.chevron}>{'>'}</Text>
          </Pressable>
        ); })}
        <Messages key={`m${version}-${school}-${user}`} school={school} user={user} />
        {students?.map(s => <Transport key={`${s.studentId}-${version}-${school}-${user}`} school={school} user={user} student={s} />)}
        {students?.map(s => <View key={`r${s.studentId}-${version}-${school}-${user}`}><NotRiding school={school} user={user} student={s} /><History school={school} user={user} student={s} /></View>)}
        <Holidays key={`h${version}-${school}-${user}`} school={school} user={user} />
        {students && <Complaints key={`c${version}-${school}-${user}`} school={school} user={user} students={students} />}
        {actions && (
          <View style={{ gap: space(1), marginTop: space(2) }}>
            <Button tone="quiet" label={t('claim.add')} onPress={actions.onAddChild} />
            <Button tone="quiet" label={t('signin.out')} onPress={actions.onSignOut} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  askCard: { gap: space(1), padding: space(2), borderRadius: radius.md, backgroundColor: color.surface },
  askChoice: { paddingHorizontal: space(3), paddingVertical: space(1.5) },
  brandRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space(1) },
  list: { padding: space(3), gap: space(2) },
  brand: { color: color.text, fontSize: type.hero, fontWeight: '800', letterSpacing: 0.3, marginTop: space(2) },
  devRow: { flexDirection: 'row', gap: space(1) },
  input: { flex: 1, backgroundColor: color.surface, color: color.text, borderRadius: radius.md, paddingHorizontal: space(2), height: 44, borderWidth: 1, borderColor: color.line },
  title: { color: color.text, fontSize: type.title, fontWeight: '700', marginTop: space(1) },
  card: { flexDirection: 'row', alignItems: 'center', gap: space(2), backgroundColor: color.surface, borderRadius: radius.lg, padding: space(2.5), borderWidth: 1, borderColor: color.line },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: color.accent, fontWeight: '800', fontSize: type.body },
  cardTitle: { color: color.text, fontSize: type.body, fontWeight: '700' },
  chevron: { color: color.muted, fontSize: type.title },
  muted: { color: color.muted, fontSize: type.small, marginTop: 2 },
  notice: { color: color.warn, fontSize: type.small },
  error: { color: color.danger, fontSize: type.small, marginTop: space(1) },
  mapEmpty: { alignItems: 'center', justifyContent: 'center', padding: space(4) },
  emptyText: { color: color.muted, fontSize: type.body, textAlign: 'center' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0 },
  retry: { marginTop: space(1.5), alignSelf: 'flex-start', backgroundColor: color.raised, borderRadius: radius.pill, paddingHorizontal: space(2.5), paddingVertical: space(1.5) },
  back: { margin: space(2), alignSelf: 'flex-start', backgroundColor: 'rgba(20,26,34,0.92)', borderRadius: radius.pill, paddingHorizontal: space(2.5), paddingVertical: space(1.5), borderWidth: 1, borderColor: color.line },
  backText: { color: color.text, fontWeight: '700' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(20,26,34,0.96)', borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space(3), paddingBottom: space(5), borderTopWidth: 1, borderColor: color.line, gap: space(0.5) },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: color.line, marginBottom: space(1.5) },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(1) },
  dot: { width: 10, height: 10, borderRadius: 5 },
  status: { fontSize: type.title, fontWeight: '800' },
  exception: { borderWidth: 1, borderRadius: radius.md, padding: space(1.5), marginBottom: space(1), gap: 4 },
  source: { color: color.muted, fontSize: 12, marginTop: space(1) },
  stop: { color: color.text, fontSize: type.body, fontWeight: '700', marginTop: space(0.5) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1) },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space(2), borderRadius: radius.pill, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  chipOn: { backgroundColor: color.accent, borderColor: color.accent },
  chipText: { color: color.text, fontSize: type.small, fontWeight: '600' },
  chipTextOn: { color: color.accentText },
  markerWrap: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  markerRing: { position: 'absolute', width: 36, height: 36, borderRadius: 18 },
  markerDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: color.bg },
  markerGlyph: { color: color.accentText, fontWeight: '900' },
});
