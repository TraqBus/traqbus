// Boarding list for the active trip (ADR 0012). Taps show at once and are queued; the queue
// retries every few seconds, so marks taken in a dead zone go through when signal returns.
import { useEffect, useMemo, useRef, useState } from 'react';
import { markKey, MarkQueue, memoryMarks, nextKind, stateLabel, withPending, type Rejected } from '../../../packages/api-client/src/boarding.ts';
import { studentName, type AttendanceRow, type Mark, type MarkKind } from '../../../packages/api-client/src/index.ts';
import { listAttendance, markAttendance, type Identity } from './api.ts';
import { useLang } from './lang.tsx';

const RETRY_MS = 5000;

export function Boarding({ identity, tripId, onBusRolls }: { identity: Identity; tripId: string; onBusRolls?: (rolls: string[]) => void }) {
  const { t, lang } = useLang();
  const verb = (kind: MarkKind) => t(markKey(kind));
  const who = (row: AttendanceRow) => studentName(row) ?? t('board.roll', { roll: row.rosterNumber });
  const whoById = (id: string) => { const row = shown?.find(s => s.studentId === id); return row ? who(row) : id; };
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [pending, setPending] = useState<Mark[]>([]);
  const [rejected, setRejected] = useState<Rejected[]>([]);
  const [loadError, setLoadError] = useState(false);
  const queue = useRef<MarkQueue | null>(null);
  // A sent mark leaves the queue, so the server's answer (the student's state now) goes into the list.
  queue.current ??= new MarkQueue(memoryMarks(), async mark => {
    const result = await markAttendance(identity, tripId, mark);
    setRows(current => current?.map(r => r.studentId === mark.studentId ? { ...r, state: result.state, at: result.at } : r) ?? current);
  });

  async function sync() {
    const q = queue.current!;
    const refused = await q.flush();
    if (refused.length) setRejected(r => [...r, ...refused]);
    setPending(await q.pending());
  }
  async function load() {
    try { setRows(await listAttendance(identity, tripId)); setLoadError(false); } catch { setLoadError(true); }
  }
  useEffect(() => {
    void load();
    const timer = setInterval(() => void sync(), RETRY_MS);
    return () => clearInterval(timer);
  }, [tripId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function tap(studentId: string, kind: MarkKind) {
    const q = queue.current!;
    await q.add({ studentId, kind, recordedAt: Date.now(), clientEventId: crypto.randomUUID(), source: 'manual' });
    setPending(await q.pending());
    void sync();
  }

  const shown = useMemo(() => rows ? withPending(rows, pending) : null, [rows, pending]);
  const onBusKey = shown?.filter(r => r.state === 'boarded').map(r => r.rosterNumber).join(',') ?? '';
  useEffect(() => { onBusRolls?.(onBusKey ? onBusKey.split(',') : []); }, [onBusKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const onBus = shown?.filter(r => r.state === 'boarded').length ?? 0;

  if (!shown) return (
    <section aria-label={t('board.region')} style={{ marginTop: 16 }}>
      {loadError ? <p>{t('board.loadFailed')} <button type="button" onClick={() => void load()}>{t('action.retry')}</button></p> : <p>{t('board.loading')}</p>}
    </section>
  );
  return (
    <section aria-label={t('board.region')} style={{ marginTop: 16 }}>
      <h2 style={{ fontSize: 18 }}>{t('board.heading', { n: onBus })}</h2>
      {pending.length > 0 && <p role="status" style={{ color: '#92400e' }}>{t('board.pending', { n: pending.length })}</p>}
      {/* The server's reason (English) follows the translated line: it says why. */}
      {rejected.map(r => <p key={r.mark.clientEventId} role="alert" style={{ color: '#b91c1c' }}>
        {t('board.notSaved', { who: whoById(r.mark.studentId), action: verb(r.mark.kind) })}{r.reason ? ` ${r.reason}` : ''}</p>)}
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {shown.map(row => {
          const next = nextKind(row.state);
          return (
            <li key={row.studentId} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid #e5e7eb' }}>
              <span style={{ flex: 1 }}><strong>{who(row)}</strong> <span style={{ color: '#6b7280' }}>{stateLabel(row.state, lang)}</span>
                {row.state !== null && <>{' '}<button type="button" onClick={() => void tap(row.studentId, 'cleared')} aria-label={t('mark.undoAria', { who: who(row) })}
                  style={{ background: 'none', border: 'none', color: '#6b7280', textDecoration: 'underline', cursor: 'pointer' }}>{t('mark.undo')}</button></>}</span>
              {next && <button type="button" onClick={() => void tap(row.studentId, next)} aria-label={t('mark.aria', { who: who(row), action: verb(next) })}>{verb(next)}</button>}
              {row.state === null && <button type="button" onClick={() => void tap(row.studentId, 'absent')} aria-label={t('mark.aria', { who: who(row), action: t('mark.absent') })}>{t('mark.absent')}</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
