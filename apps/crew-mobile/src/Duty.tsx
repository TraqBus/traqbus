// The crew's day around a trip (ADR 0018): check in, the stops, who to call, SOS and bus problems.
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { ApiError, directionsTo, ISSUE_CATEGORIES, VEHICLE_CHECKS, type Duty, type IssueCategory, type TripRow, type VehicleCheck, watchSos } from '../../../packages/api-client/src/index.ts';
import { locale } from '../../../packages/i18n/src/index.ts';
import { api, crewSession } from './api.ts';
import { useLang } from './lang.tsx';
import { PhotoField, type Photo } from './photo.tsx';
import { color, radius, space, type } from './theme.ts';
import { Button, Field, ui } from './ui.tsx';

type Who = { school: string; user: string };
type DutyState = { duty: Duty | null; failed: boolean; setDuty: (d: Duty) => void };
const REFRESH_MS = 5 * 60_000;
// A UUID without a crypto dependency: it only has to be unique, it is never a secret.
const newId = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
const dial = (phone: string) => void Linking.openURL(`tel:${phone}`);

export function useDuty(school: string, user: string): DutyState {
  const [duty, setDuty] = useState<Duty | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setDuty(null);
    const load = () => api.getDuty(crewSession(school, user)).then(d => { if (live) { setDuty(d); setFailed(false); } }, () => { if (live) setFailed(true); });
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => { live = false; clearInterval(timer); };
  }, [school, user]);
  return { duty, failed, setDuty };
}

export function DutyCard({ school, user, state: { duty, failed, setDuty }, trips }: Who & { state: DutyState; trips: TripRow[] }) {
  const { t, lang } = useLang();
  const [checkFailed, setCheckFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [faults, setFaults] = useState<VehicleCheck[]>([]);
  if (!duty) return failed ? <Text style={styles.muted}>{t('duty.failed')}</Text> : null;
  const checkIn = () => { setBusy(true); setCheckFailed(false); api.checkIn(crewSession(school, user), faults).then(r => setDuty({ ...duty, ...r }), () => setCheckFailed(true)).finally(() => setBusy(false)); };
  const { phone, emergencyPhone } = duty.school;
  return (
    <View style={{ gap: space(1.5) }}>
      {duty.checkedInAt ? <Text accessibilityLiveRegion="polite" style={styles.text}>{t('duty.checkedIn', { time: new Date(duty.checkedInAt).toLocaleTimeString(locale(lang), { hour: 'numeric', minute: '2-digit' }) })}</Text>
        : <>
          <Text style={styles.text}>{t('duty.check')}</Text>
          <View style={styles.chips}>{VEHICLE_CHECKS.map(c => { const on = faults.includes(c); return (
            <Pressable key={c} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => setFaults(f => on ? f.filter(x => x !== c) : [...f, c])} style={[styles.chip, on && styles.chipOn]}>
              <Text style={[styles.text, on && { color: color.accentText }]}>{t(`duty.check.${c}`)}</Text>
            </Pressable>
          ); })}</View>
          <Button tone="quiet" busy={busy} label={t('duty.checkIn')} onPress={checkIn} />
        </>}
      {duty.checkedInAt && !!duty.faults?.length && <Text style={styles.text}>{t('duty.faults', { list: duty.faults.map(c => t(`duty.check.${c}`)).join(', ') })}</Text>}
      {checkFailed && <Text accessibilityRole="alert" style={ui.error}>{t('error.offline')}</Text>}
      {trips.map(trip => { const today = duty.trips.find(x => x.tripId === trip.tripId), stops = today?.stops ?? []; return (stops.length > 0 || !!today?.notRiding?.length) && (
        <View key={trip.tripId} style={styles.card}>
          <Text accessibilityRole="header" style={styles.strong}>{t('duty.stops')}{trip.routeName ? `: ${trip.routeName}` : ''}</Text>
          {trip.vehicleRegistration && <Text style={styles.muted}>{t('duty.bus', { bus: trip.vehicleRegistration })}</Text>}
          {today?.notes?.map((n, i) => <Text key={i} style={styles.strong}>{n}</Text>)}
          {!!today?.notRiding?.length && <Text style={styles.strong}>{t('duty.notRiding', { list: today.notRiding.join(', ') })}</Text>}
          {stops.map((s, i) => (
            <Pressable key={s.id} accessibilityRole="link" accessibilityLabel={`${s.name}. ${t('duty.directions')}`} disabled={s.skipped} onPress={() => void Linking.openURL(directionsTo(s))} style={styles.stop}>
              <Text style={[styles.text, { flex: 1 }]}>{i + 1}. {s.name}{s.time ? `, ${s.time}` : ''}</Text>
              <Text style={s.skipped ? styles.strong : styles.muted}>{t(s.skipped ? 'duty.skipped' : 'duty.directions')}</Text>
            </Pressable>
          ))}
        </View>
      ); })}
      {phone && <Button tone="quiet" label={t('contact.office', { phone })} onPress={() => dial(phone)} />}
      {emergencyPhone && <Button tone="quiet" label={t('contact.emergency', { phone: emergencyPhone })} onPress={() => dial(emergencyPhone)} />}
    </View>
  );
}

export function Sos({ school, user, tripId, duty }: Who & { tripId: string; duty: Duty | null }) {
  const { t } = useLang();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const send = () => {
    setState('sending');
    // The last position the phone already has: an SOS never waits for a new one.
    watchSos(Location.getLastKnownPositionAsync().catch(() => null).then(at =>
      api.raiseSos(crewSession(school, user), tripId, at && { latitude: at.coords.latitude, longitude: at.coords.longitude })), setState);
  };
  const ask = () => Alert.alert(t('sos.title'), t('sos.confirm'), [{ text: t('sos.cancel'), style: 'cancel' }, { text: t('sos.send'), style: 'destructive', onPress: send }]);
  const phone = duty?.school.emergencyPhone ?? duty?.school.phone;
  return (
    <View style={{ gap: space(1) }}>
      <Button tone="danger" label={t('sos.button')} busy={state === 'sending'} onPress={ask} />
      {state !== 'idle' && <>
        {state !== 'sending' && <Text accessibilityRole="alert" style={ui.error}>{t(`sos.${state}`)}</Text>}
        <Button tone="quiet" label="112" onPress={() => dial('112')} />
        {phone && <Button tone="quiet" label={t('contact.emergency', { phone })} onPress={() => dial(phone)} />}
      </>}
    </View>
  );
}

export function IssueReport({ school, user, tripId }: Who & { tripId: string }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [id, setId] = useState(newId); // kept through a failed send, so a retry is the same report
  const [category, setCategory] = useState<IssueCategory>('breakdown');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'photoFailed' | 'failed' | 'changed'>('idle');
  const send = async () => {
    setState('sending');
    try {
      await api.reportIssue(crewSession(school, user), { id, tripId, category, ...(note.trim() ? { note: note.trim() } : {}) });
      // The report is in; a photo that fails does not undo it.
      const photoSent = !photo || await api.uploadFile(crewSession(school, user), { ownerKind: 'issue', ownerId: id, ...photo.file }).then(() => true, () => false);
      setState(photoSent ? 'sent' : 'photoFailed'); setOpen(false); setNote(''); setPhoto(null); setId(newId());
    } catch (e) { if (e instanceof ApiError && e.status === 409) { setId(newId()); setState('changed'); } else setState('failed'); }
  };
  return (
    <View style={{ gap: space(1) }}>
      {!open && <Button tone="quiet" label={t('issue.report')} onPress={() => { setOpen(true); setState('idle'); }} />}
      {open && <>
        <Text style={ui.label}>{t('issue.what')}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('issue.what')} style={styles.chips}>{ISSUE_CATEGORIES.map(c => (
          <Pressable key={c} accessibilityRole="radio" accessibilityState={{ selected: c === category }} onPress={() => setCategory(c)} style={[styles.chip, c === category && styles.chipOn]}>
            <Text style={[styles.text, c === category && { color: color.accentText }]}>{t(`issue.${c}`)}</Text>
          </Pressable>
        ))}</View>
        <Field label={t('issue.note')} value={note} onChangeText={setNote} maxLength={500} />
        <PhotoField label={t('issue.photo')} photo={photo} onChange={setPhoto} />
        <Button label={t('issue.send')} busy={state === 'sending'} onPress={() => void send()} />
        <Button tone="quiet" label={t('issue.close')} onPress={() => setOpen(false)} />
      </>}
      {(state === 'sent' || state === 'photoFailed') && <Text accessibilityLiveRegion="polite" style={styles.text}>{t(`issue.${state}`)}</Text>}
      {(state === 'failed' || state === 'changed') && <Text accessibilityRole="alert" style={ui.error}>{t(state === 'failed' ? 'error.offline' : 'error.sentBefore')}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 4, backgroundColor: color.surface, borderRadius: radius.lg, padding: space(2), borderWidth: 1, borderColor: color.line },
  stop: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: space(1) },
  strong: { color: color.text, fontSize: type.body, fontWeight: '700' },
  text: { color: color.text, fontSize: type.body },
  muted: { color: color.muted, fontSize: type.small },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1) },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space(2), borderRadius: radius.pill, backgroundColor: color.raised },
  chipOn: { backgroundColor: color.accent },
});
