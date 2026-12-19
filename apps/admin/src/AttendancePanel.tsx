// The office's read-only view of one trip's attendance (ADR 0012): each student's latest mark and
// when it was tapped, from the same list the crew phone uses. Refresh to see new taps.
import { useEffect, useState } from 'react';
import { stateLabel } from '../../../packages/api-client/src/boarding.ts';
import { studentName, type AttendanceRow } from '../../../packages/api-client/src/index.ts';
import { locale } from '../../../packages/i18n/src/index.ts';
import { listAttendance, ops, type Identity } from './api.ts';
import { useLang } from './lang.tsx';
import { errorMsg, show, type Msg } from './messages.ts';

export function AttendancePanel({ identity, tripId, label, serviceDate }: { identity: Identity; tripId: string; label: string; serviceDate: string }) {
  const { t, lang } = useLang();
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [told, setTold] = useState<Set<string>>(new Set()); // children whose parents said they will not ride
  const [error, setError] = useState<Msg | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    listAttendance(identity, tripId).then(list => { if (live) setRows(list); }, e => { if (live) setError(errorMsg(e)); });
    ops.listAbsences(identity, serviceDate).then(list => { if (live) setTold(new Set(list.map(a => a.studentId))); }, () => {});
    return () => { live = false; };
  }, [identity, tripId, attempt, serviceDate]);
  const time = (at: number) => new Date(at).toLocaleTimeString(locale(lang), { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const count = (state: AttendanceRow['state']) => rows?.filter(r => r.state === state).length ?? 0;

  return (
    <section aria-label={t('attendance.region', { trip: label })}>
      <p role="alert" style={{ color: 'var(--bad)', margin: 0 }}>{show(t, error)}</p>
      <p role="status" style={{ margin: '4px 0' }}>
        {rows ? t('attendance.summary', { boarded: count('boarded'), dropped: count('dropped'), none: count(null) }) : !error && t('status.loading')}{' '}
        <button type="button" onClick={() => setAttempt(a => a + 1)}>{t('board.refresh')}</button>
      </p>
      {rows && rows.length === 0 && <p>{t('attendance.empty')}</p>}
      {rows && rows.length > 0 && (
        <table>
          <caption style={{ textAlign: 'left' }}>{t('attendance.caption', { trip: label })}</caption>
          <thead><tr><th>{t('assign.rollNo')}</th><th>{t('attendance.student')}</th><th>{t('attendance.mark')}</th><th>{t('attendance.time')}</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.studentId}>
                <td>{r.rosterNumber}</td>
                <td>{studentName(r) ?? '-'}</td>
                <td>{stateLabel(r.state, lang)}{told.has(r.studentId) && <> <small>{t('attendance.notRiding')}</small></>}</td>
                <td>{r.at ? time(r.at) : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
