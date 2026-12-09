// Boarding list on the crew phone (ADR 0012). Taps show at once; unsent marks are kept on the
// phone and sent in order every few seconds, so a dead zone or an app restart loses nothing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MarkQueue, nextKind, stateLabel, withPending, type Rejected } from '../../../packages/api-client/src/boarding.ts';
import type { AttendanceRow, Mark, MarkKind } from '../../../packages/api-client/src/index.ts';
import { api, crewSession } from './api.ts';
import { sqliteMarks, type ActiveTrip } from './store.ts';
import { color, radius, space, type } from './theme.ts';

const RETRY_MS = 5000;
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

export function Boarding({ trip }: { trip: ActiveTrip }) {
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

  async function tap(studentId: string, kind: MarkKind) {
    const q = queue.current!;
    await q.add({ studentId, kind, recordedAt: Date.now(), clientEventId: uuid(), source: 'manual' });
    setPending(await q.pending());
    void sync();
  }

  const shown = useMemo(() => rows ? withPending(rows, pending) : null, [rows, pending]);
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
  undo: { color: color.muted, fontSize: type.small, textDecorationLine: 'underline', paddingVertical: 4 },
  chip: { minHeight: 44, minWidth: 64, borderRadius: radius.pill, paddingHorizontal: space(2), alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised },
  chipText: { color: color.text, fontSize: type.small, fontWeight: '800' },
});
