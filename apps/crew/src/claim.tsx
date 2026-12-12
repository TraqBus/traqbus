// Enter an invite code from the school office (ADR 0014). Shown to a signed-in person with no
// school yet, and in the parent app to add another child. Refusals are explained in the chosen
// language from the server's reason; the code itself is checked only by the server.
import { useState } from 'react';
import { ApiError, claimInvite, type ClaimRefusal } from './api.ts';
import { useLang } from './lang.tsx';

const REASONS: ClaimRefusal[] = ['invalid', 'expired', 'used', 'cancelled', 'loginDisabled'];

export function ClaimForm({ onClaimed, title = true }: { onClaimed: () => void; title?: boolean }) {
  const { t } = useLang();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ClaimRefusal | 'failed' | null>(null);

  async function submit() {
    setBusy(true); setProblem(null);
    try {
      await claimInvite(code);
      setCode('');
      onClaimed();
    } catch (error) {
      const reason = error instanceof ApiError ? (error.body as { reason?: unknown } | null)?.reason : undefined;
      setProblem(REASONS.includes(reason as ClaimRefusal) ? (reason as ClaimRefusal) : 'failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); if (code.trim()) void submit(); }} style={{ maxWidth: 520 }}>
      {title && <h2>{t('claim.title')}</h2>}
      <p>{t('claim.help')}</p>
      <label>{t('claim.code')}{' '}
        <input value={code} onChange={e => setCode(e.target.value)} autoComplete="one-time-code" autoCapitalize="characters"
          spellCheck={false} maxLength={20} style={{ fontFamily: 'monospace', fontSize: 18, letterSpacing: 2 }} />
      </label>{' '}
      <button type="submit" disabled={busy || !code.trim()}>{busy ? t('claim.working') : t('claim.submit')}</button>
      {problem && <p role="alert" style={{ color: '#b91c1c' }}>{t(`claim.${problem}`)}</p>}
    </form>
  );
}
