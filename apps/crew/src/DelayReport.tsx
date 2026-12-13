// The crew tells the school and parents the bus is running late (ADR 0015). Advisory only: the
// trip runs as planned. Shown before and during a trip.
import { useState, type FormEvent } from 'react';
import { reportDelay, type Identity } from './api.ts';
import { ApiError } from '../../../packages/api-client/src/index.ts';
import { useLang } from './lang.tsx';

export const DELAY_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120];

export function DelayReport({ identity, tripId, reported }: { identity: Identity; tripId: string; reported?: number | null }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(15);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = sent ?? reported ?? null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await reportDelay(identity, tripId, minutes, note.trim() || undefined);
      setSent(result.delay.minutes);
      setOpen(false);
      setNote('');
    } catch (err) {
      if (err instanceof ApiError) {
        const reason = (err.body as { error?: unknown } | null)?.error;
        setError(err.status === 401 ? t('error.signIn') : t('error.generic', { status: err.status }) + (typeof reason === 'string' ? ` ${reason}` : ''));
      } else setError(t('error.offline'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      {current !== null && <p role="status" style={{ margin: '4px 0', color: '#92400e' }}>{sent !== null ? t('delay.sent', { n: current }) : t('delay.current', { n: current })}</p>}
      {!open && <button type="button" onClick={() => setOpen(true)}>{t('delay.report')}</button>}
      {open && (
        <form onSubmit={submit}>
          <label>{t('delay.minutes')}{' '}
            <select value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
              {DELAY_CHOICES.map(n => <option key={n} value={n}>{t('delay.option', { n })}</option>)}
            </select>
          </label>{' '}
          <label>{t('delay.note')} <input value={note} maxLength={140} onChange={e => setNote(e.target.value)} /></label>{' '}
          <button type="submit" disabled={busy}>{t(busy ? 'delay.sending' : 'delay.send')}</button>{' '}
          <button type="button" onClick={() => setOpen(false)} disabled={busy}>{t('delay.close')}</button>
        </form>
      )}
      {error && <p role="alert" style={{ margin: '4px 0', color: '#b91c1c' }}>{error}</p>}
    </div>
  );
}
