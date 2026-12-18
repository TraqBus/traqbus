// Enter an invite code from the school office (ADR 0014). Shown to a signed-in person with no
// school yet, and in the parent app to add another child. Refusals are explained in the chosen
// language from the server's reason; the code itself is checked only by the server.
import { useId, useRef, useState } from 'react';
import { ApiError, claimInvite, type ClaimRefusal, type ClaimResult } from './api.ts';
import { useLang } from './lang.tsx';

const REASONS: ClaimRefusal[] = ['invalid', 'expired', 'used', 'cancelled', 'loginDisabled', 'tooManyTries', 'phoneRequired', 'phoneMismatch'];

export function ClaimForm({ onClaimed, title = true, doneText }: { onClaimed: (result: ClaimResult) => void; title?: boolean; doneText?: string }) {
  const { t } = useLang();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ClaimRefusal | 'failed' | null>(null);
  const [done, setDone] = useState(false);
  // A second Enter before the first answer would send the code again and be told it is used.
  const sending = useRef(false);
  const errorId = useId();

  async function submit() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true); setProblem(null); setDone(false);
    try {
      const result = await claimInvite(code);
      setCode('');
      setDone(true);
      onClaimed(result);
    } catch (error) {
      const reason = error instanceof ApiError ? (error.body as { reason?: unknown } | null)?.reason : undefined;
      setProblem(REASONS.includes(reason as ClaimRefusal) ? (reason as ClaimRefusal) : 'failed');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); if (code.trim()) void submit(); }} style={{ maxWidth: 520 }}>
      {title && <h2>{t('claim.title')}</h2>}
      <p>{t('claim.help')}</p>
      <label>{t('claim.code')}{' '}
        <input value={code} onChange={e => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" inputMode="text" enterKeyHint="go"
          aria-invalid={problem ? true : undefined} aria-describedby={problem ? errorId : undefined}
          spellCheck={false} maxLength={20} style={{ fontFamily: 'monospace', fontSize: 18, letterSpacing: 2 }} />
      </label>{' '}
      <button type="submit" disabled={busy || !code.trim()}>{busy ? t('claim.working') : t('claim.submit')}</button>
      {problem && <p id={errorId} role="alert" style={{ color: '#b91c1c' }}>{t(`claim.${problem}`)}</p>}
      {/* Kept mounted so the success line is announced when it appears. */}
      <p role="status">{done && doneText ? doneText : ''}</p>
    </form>
  );
}
