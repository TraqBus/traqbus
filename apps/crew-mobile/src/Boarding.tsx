// Boarding list on the crew phone (ADR 0012). Taps show at once; unsent marks are kept on the
// phone and sent in order every few seconds, so a dead zone or an app restart loses nothing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { MarkQueue, nextKind, scanOutcome, shouldAnnounce, stateLabel, withPending, type Rejected, type ScanMode } from '../../../packages/api-client/src/boarding.ts';
import type { AttendanceRow, Mark, MarkKind } from '../../../packages/api-client/src/index.ts';
import { api, crewSession } from './api.ts';
import { sqliteMarks, type ActiveTrip } from './store.ts';
import { color, radius, space, type } from './theme.ts';

const RETRY_MS = 5000;
const DROP = '#6AA8FF'; // drop-off mode colour, distinct from boarding green
const verb = (kind: MarkKind) => kind === 'boarded' ? 'Boarded' : kind === 'dropped' ? 'Dropped off' : kind === 'absent' ? 'Absent' : 'Undo';
const uuid = () => globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});

function Chip({ label, onPress, tone }: { label: string; onPress: () => void; tone: 'accent' | 'quiet' }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [styles.chip, tone === 'accent' && { backgroundColor: color.accent }, pressed && { opacity: 0.75 }]}>
      <Text style={[styles.chipText, tone === 'accent' && { color: color.accentText }]}>{label.split(' for ')[0]}</Text>
    </Pressable>
  );
}

export function Boarding({ trip, onBusRolls }: { trip: ActiveTrip; onBusRolls?: (rolls: string[]) => void }) {
  const session = crewSession(trip.school, trip.user);
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [pending, setPending] = useState<Mark[]>([]);
  const [rejected, setRejected] = useState<Rejected[]>([]);
  const [loadError, setLoadError] = useState(false);
  const queue = useRef<MarkQueue | null>(null);
  queue.current ??= new MarkQueue(sqliteMarks(trip.tripId), async mark => {
    const result = await api.markAttendance(session, trip.tripId, mark);
    setRows(current => current?.map(r => r.studentId === mark.studentId ? { ...r, state: result.state, at: result.at } : r) ?? current);
  });

  async function sync() {
    const q = queue.current!;
    const refused = await q.flush().catch(() => []);
    if (refused.length) setRejected(r => [...r, ...refused]);
    setPending(await q.pending());
  }
  async function load() {
    try { setRows(await api.listAttendance(session, trip.tripId)); setLoadError(false); } catch { setLoadError(true); }
  }
  useEffect(() => {
    void load();
    void sync();
    const timer = setInterval(() => void sync(), RETRY_MS);
    return () => clearInterval(timer);
  }, [trip.tripId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function tap(studentId: string, kind: MarkKind, source: 'manual' | 'qr' = 'manual') {
    const q = queue.current!;
    await q.add({ studentId, kind, recordedAt: Date.now(), clientEventId: uuid(), source });
    setPending(await q.pending());
    void sync();
  }

  const shown = useMemo(() => rows ? withPending(rows, pending) : null, [rows, pending]);
  const onBusKey = shown?.filter(r => r.state === 'boarded').map(r => r.rosterNumber).join(',') ?? '';
  useEffect(() => { onBusRolls?.(onBusKey ? onBusKey.split(',') : []); }, [onBusKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<{ text: string; tone: 'ok' | 'warn'; roll?: string } | null>(null);
  const [mode, setMode] = useState<ScanMode>('boarding');
  const [permission, requestPermission] = useCameraPermissions();
  const lastScan = useRef<{ studentId: string; at: number } | null>(null);
  const lastNote = useRef<{ key: string; at: number } | null>(null);
  function note(text: string, tone: 'ok' | 'warn', roll?: string) {
    // The camera reports the same unusable code on every frame; show and buzz once.
    const announce = shouldAnnounce(lastNote.current, text, roll, Date.now());
    if (!announce) return;
    lastNote.current = announce;
    setScanNote({ text, tone, roll });
    // Boarding: one short buzz. Drop-off: two short buzzes. Problem: long buzzes.
    Vibration.vibrate(tone === 'warn' ? [0, 300, 120, 300] : mode === 'boarding' ? 60 : [0, 60, 90, 60]);
  }
  function onScan(data: string) {
    if (!shown) return;
    const now = Date.now();
    const outcome = scanOutcome(data, shown, lastScan.current, now, mode);
    if (outcome.kind === 'repeat') return;
    if (outcome.kind === 'not-a-card') return note('This is not a Traqbus boarding card.', 'warn');
    if (outcome.kind === 'not-on-trip') return note('This student is not on this bus. Check the card.', 'warn');
    if (outcome.kind === 'already') return note(outcome.state === 'boarded' ? 'Already on the bus. Nothing changed.' : 'Already dropped off. Nothing changed.', 'warn', outcome.rosterNumber);
    if (outcome.kind === 'not-boarded') return note('Was never marked on the bus. Check the card, then mark below if right.', 'warn', outcome.rosterNumber);
    lastScan.current = { studentId: outcome.studentId, at: now };
    void tap(outcome.studentId, outcome.mark, 'qr');
    note(outcome.mark === 'boarded' ? 'Boarded' : 'Dropped off', 'ok', outcome.rosterNumber);
  }
  async function openScanner() {
    const granted = permission?.granted || (await requestPermission()).granted;
    if (granted) { setScanNote(null); setScanning(true); }
    else setScanNote({ text: 'Camera is off for Traqbus. Allow it in Settings to scan cards, or mark by roll number below.', tone: 'warn' });
  }
  if (!shown) return (
    <View style={styles.box}>
      {loadError
        ? <Pressable accessibilityRole="button" onPress={() => void load()}><Text style={styles.muted}>Could not load the student list. Tap to retry.</Text></Pressable>
        : <Text style={styles.muted}>Loading students…</Text>}
    </View>
  );
  const onBus = shown.filter(r => r.state === 'boarded').length;
  return (
    <View style={styles.box}>
      <Text style={styles.title}>Students <Text style={styles.muted}>({onBus} on bus)</Text></Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Scan boarding cards" onPress={() => void openScanner()}
        style={({ pressed }) => [styles.scan, pressed && { opacity: 0.8 }]}>
        <Text style={styles.scanText}>Scan boarding cards</Text>
      </Pressable>
      {!scanning && scanNote && <Text style={scanNote.tone === 'ok' ? styles.ok : styles.warn}>{scanNote.text}</Text>}
      <Modal visible={scanning} animationType="slide" onRequestClose={() => setScanning(false)}>
        <View style={[styles.camWrap, { borderColor: mode === 'boarding' ? color.accent : DROP, borderWidth: 6 }]}>
          {/* Camera behind; the mode bar and panel draw over it. */}
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => onScan(data)} />
          <View style={[styles.modeBar, { backgroundColor: mode === 'boarding' ? color.accent : DROP }]}>
            {(['boarding', 'dropoff'] as const).map(m => (
              <Pressable key={m} accessibilityRole="radio" accessibilityState={{ checked: mode === m }} accessibilityLabel={m === 'boarding' ? 'Boarding mode' : 'Drop-off mode'}
                onPress={() => { setMode(m); setScanNote(null); lastScan.current = null; }} style={[styles.modeBtn, mode === m && styles.modeOn]}>
                <Text style={[styles.modeText, mode === m && { color: color.text }]}>{m === 'boarding' ? 'GETTING ON' : 'GETTING OFF'}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.camPanel}>
            <Text style={styles.title}>{onBus} on bus</Text>
            {scanNote?.roll && <Text style={[styles.rollBig, scanNote.tone === 'warn' && { color: color.warn }]}>Roll {scanNote.roll}</Text>}
            <Text accessibilityLiveRegion="polite" style={scanNote?.tone === 'warn' ? styles.warnBig : styles.okBig}>
              {scanNote ? (scanNote.roll ? `Roll ${scanNote.roll}: ${scanNote.text}` : scanNote.text)
                : mode === 'boarding' ? 'Scan each card as children get on.' : 'Scan each card as children get off.'}</Text>
            {pending.length > 0 && <Text style={styles.warn}>{pending.length} waiting for signal</Text>}
            <Pressable accessibilityRole="button" accessibilityLabel="Done scanning" onPress={() => setScanning(false)} style={styles.scan}>
              <Text style={styles.scanText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      {pending.length > 0 && <Text accessibilityRole="text" style={styles.warn}>{pending.length} mark{pending.length === 1 ? '' : 's'} waiting for signal. Kept on the phone and sent automatically.</Text>}
      {rejected.map(r => <Text key={r.mark.clientEventId} accessibilityRole="alert" style={styles.error}>
        Roll {shown.find(s => s.studentId === r.mark.studentId)?.rosterNumber ?? r.mark.studentId}: {verb(r.mark.kind)} was not saved. {r.reason}</Text>)}
      {shown.map(row => {
        const next = nextKind(row.state);
        return (
          <View key={row.studentId} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.roll}>Roll {row.rosterNumber}</Text>
              <Text style={[styles.muted, row.state === 'boarded' && { color: color.accent }]}>{stateLabel(row.state)}</Text>
              {row.state !== null && <Pressable accessibilityRole="button" accessibilityLabel={`Undo for roll ${row.rosterNumber}`} hitSlop={8} onPress={() => void tap(row.studentId, 'cleared')}>
                <Text style={styles.undo}>Undo</Text></Pressable>}
            </View>
            {next && <Chip tone="accent" label={`${verb(next)} for roll ${row.rosterNumber}`} onPress={() => void tap(row.studentId, next)} />}
            {row.state === null && <Chip tone="quiet" label={`Absent for roll ${row.rosterNumber}`} onPress={() => void tap(row.studentId, 'absent')} />}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space(2), gap: space(1) },
  title: { color: color.text, fontSize: type.body, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(1), paddingVertical: space(1), borderTopWidth: 1, borderTopColor: color.line },
  roll: { color: color.text, fontSize: type.body, fontWeight: '700' },
  muted: { color: color.muted, fontSize: type.small },
  warn: { color: color.warn, fontSize: type.small, fontWeight: '600' },
  error: { color: color.danger, fontSize: type.small },
  scan: { minHeight: 52, borderRadius: radius.pill, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center', marginVertical: space(0.5) },
  scanText: { color: color.accentText, fontSize: type.body, fontWeight: '800' },
  ok: { color: color.accent, fontSize: type.small, fontWeight: '700' },
  okBig: { color: color.accent, fontSize: type.body, fontWeight: '800' },
  warnBig: { color: color.warn, fontSize: type.body, fontWeight: '800' },
  modeBar: { flexDirection: 'row', padding: space(1), gap: space(1), paddingTop: space(6) },
  modeBtn: { flex: 1, minHeight: 56, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  modeOn: { backgroundColor: '#000000AA' },
  modeText: { color: color.accentText, fontSize: type.body, fontWeight: '900', letterSpacing: 1 },
  rollBig: { color: color.text, fontSize: 44, fontWeight: '900', textAlign: 'center' },
  camWrap: { flex: 1, backgroundColor: '#000', justifyContent: 'space-between' },
  camPanel: { backgroundColor: color.surface, padding: space(3), gap: space(1.5), borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  undo: { color: color.muted, fontSize: type.small, textDecorationLine: 'underline', paddingVertical: 4 },
  chip: { minHeight: 44, minWidth: 64, borderRadius: radius.pill, paddingHorizontal: space(2), alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised },
  chipText: { color: color.text, fontSize: type.small, fontWeight: '800' },
});
