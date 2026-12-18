// Boarding list on the crew phone (ADR 0012). Taps show at once; unsent marks are kept on the
// phone and sent in order every few seconds, so a dead zone or an app restart loses nothing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { markKey, MarkQueue, nextKind, scanOutcome, shouldAnnounce, stateLabel, withPending, type Rejected, type ScanMode } from '../../../packages/api-client/src/boarding.ts';
import { useLang } from './lang.tsx';
import { studentName, type AttendanceRow, type Mark, type MarkKind } from '../../../packages/api-client/src/index.ts';
import { api, crewSession } from './api.ts';
import { sqliteMarks, type ActiveTrip } from './store.ts';
import { color, radius, space, type } from './theme.ts';

const RETRY_MS = 5000;
const DROP = '#6AA8FF'; // drop-off mode colour, distinct from boarding green
const uuid = () => globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});

function Chip({ text, label, onPress, tone }: { text: string; label: string; onPress: () => void; tone: 'accent' | 'quiet' }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [styles.chip, tone === 'accent' && { backgroundColor: color.accent }, pressed && { opacity: 0.75 }]}>
      <Text style={[styles.chipText, tone === 'accent' && { color: color.accentText }]}>{text}</Text>
    </Pressable>
  );
}

export function Boarding({ trip, onBusRolls }: { trip: ActiveTrip; onBusRolls?: (rolls: string[]) => void }) {
  const session = crewSession(trip.school, trip.user);
  const { t, lang } = useLang();
  const verb = (kind: MarkKind) => t(markKey(kind));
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
  const who = (row: AttendanceRow) => studentName(row) ?? t('board.roll', { roll: row.rosterNumber });
  const whoBy = (match: (row: AttendanceRow) => boolean, fallback: string) => { const row = shown?.find(match); return row ? who(row) : fallback; };
  const onBusKey = shown?.filter(r => r.state === 'boarded').map(r => r.rosterNumber).join(',') ?? '';
  useEffect(() => { onBusRolls?.(onBusKey ? onBusKey.split(',') : []); }, [onBusKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<{ text: string; tone: 'ok' | 'warn'; roll?: string } | null>(null);
  const [mode, setMode] = useState<ScanMode>('boarding');
  // A note is stored as finished text; clear it on a language switch rather than show the old one.
  useEffect(() => { setScanNote(null); lastNote.current = null; }, [lang]);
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
    if (outcome.kind === 'not-a-card') return note(t('scan.notCard'), 'warn');
    if (outcome.kind === 'not-on-trip') return note(t('scan.notOnTrip'), 'warn');
    if (outcome.kind === 'already') return note(t(outcome.state === 'boarded' ? 'scan.alreadyOn' : 'scan.alreadyOff'), 'warn', outcome.rosterNumber);
    if (outcome.kind === 'not-boarded') return note(t('scan.notBoarded'), 'warn', outcome.rosterNumber);
    lastScan.current = { studentId: outcome.studentId, at: now };
    void tap(outcome.studentId, outcome.mark, 'qr');
    note(verb(outcome.mark), 'ok', outcome.rosterNumber);
  }
  async function openScanner() {
    const granted = permission?.granted || (await requestPermission()).granted;
    if (granted) { setScanNote(null); setScanning(true); }
    else setScanNote({ text: t('scan.cameraOff'), tone: 'warn' });
  }
  if (!shown) return (
    <View style={styles.box}>
      {loadError
        ? <Pressable accessibilityRole="button" onPress={() => void load()}><Text style={styles.muted}>{t('board.loadFailedTap')}</Text></Pressable>
        : <Text style={styles.muted}>{t('board.loading')}</Text>}
    </View>
  );
  const onBus = shown.filter(r => r.state === 'boarded').length;
  return (
    <View style={styles.box}>
      <Text style={styles.title}>{t('board.heading', { n: onBus })}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('scan.button')} onPress={() => void openScanner()}
        style={({ pressed }) => [styles.scan, pressed && { opacity: 0.8 }]}>
        <Text style={styles.scanText}>{t('scan.button')}</Text>
      </Pressable>
      {!scanning && scanNote && <Text style={scanNote.tone === 'ok' ? styles.ok : styles.warn}>{scanNote.text}</Text>}
      <Modal visible={scanning} animationType="slide" onRequestClose={() => setScanning(false)}>
        <View style={[styles.camWrap, { borderColor: mode === 'boarding' ? color.accent : DROP, borderWidth: 6 }]}>
          {/* Camera behind; the mode bar and panel draw over it. */}
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => onScan(data)} />
          <View style={[styles.modeBar, { backgroundColor: mode === 'boarding' ? color.accent : DROP }]}>
            {(['boarding', 'dropoff'] as const).map(m => (
              <Pressable key={m} accessibilityRole="radio" accessibilityState={{ checked: mode === m }} accessibilityLabel={t(m === 'boarding' ? 'scan.modeOnAria' : 'scan.modeOffAria')}
                onPress={() => { setMode(m); setScanNote(null); lastScan.current = null; }} style={[styles.modeBtn, mode === m && styles.modeOn]}>
                <Text style={[styles.modeText, lang === 'hi' && { letterSpacing: 0 }, mode === m && { color: color.text }]}>{/* The arrow carries the meaning for anyone who cannot read the label: up into the bus, down out of it. */}
                  {m === 'boarding' ? '▲ ' : '▼ '}{t(m === 'boarding' ? 'scan.modeOn' : 'scan.modeOff')}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.camPanel}>
            <Text style={styles.title}>{t('board.onBus', { n: onBus })}</Text>
            {scanNote?.roll && <Text style={[styles.rollBig, scanNote.tone === 'warn' && { color: color.warn }]}>{whoBy(r => r.rosterNumber === scanNote.roll, t('board.roll', { roll: scanNote.roll }))}</Text>}
            <Text accessibilityLiveRegion="polite" style={scanNote?.tone === 'warn' ? styles.warnBig : styles.okBig}>
              {scanNote ? (scanNote.roll ? t('scan.rollNote', { who: whoBy(r => r.rosterNumber === scanNote.roll, t('board.roll', { roll: scanNote.roll })), text: scanNote.text }) : scanNote.text)
                : t(mode === 'boarding' ? 'scan.hintOn' : 'scan.hintOff')}</Text>
            {pending.length > 0 && <Text style={styles.warn}>{t('scan.waiting', { n: pending.length })}</Text>}
            <Pressable accessibilityRole="button" accessibilityLabel={t('scan.doneAria')} onPress={() => setScanning(false)} style={styles.scan}>
              <Text style={styles.scanText}>{t('scan.done')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      {pending.length > 0 && <Text accessibilityRole="text" style={styles.warn}>{t('board.pendingPhone', { n: pending.length })}</Text>}
      {/* The server's reason (English) follows the translated line: it says why. */}
      {rejected.map(r => <Text key={r.mark.clientEventId} accessibilityRole="alert" style={styles.error}>
        {t('board.notSaved', { who: whoBy(s => s.studentId === r.mark.studentId, r.mark.studentId), action: verb(r.mark.kind) })}{r.reason ? ` ${r.reason}` : ''}</Text>)}
      {shown.map(row => {
        const next = nextKind(row.state);
        return (
          <View key={row.studentId} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.roll}>{who(row)}</Text>
              <Text style={[styles.muted, row.state === 'boarded' && { color: color.accent }]}>{stateLabel(row.state, lang)}</Text>
              {row.state !== null && <Pressable accessibilityRole="button" accessibilityLabel={t('mark.undoAria', { who: who(row) })} hitSlop={8} onPress={() => void tap(row.studentId, 'cleared')}>
                <Text style={styles.undo}>{t('mark.undo')}</Text></Pressable>}
            </View>
            {next && <Chip tone="accent" text={verb(next)} label={t('mark.aria', { who: who(row), action: verb(next) })} onPress={() => void tap(row.studentId, next)} />}
            {row.state === null && <Chip tone="quiet" text={t('mark.absent')} label={t('mark.aria', { who: who(row), action: t('mark.absent') })} onPress={() => void tap(row.studentId, 'absent')} />}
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
