// The invite code from the school office (ADR 0014): links this sign-in to one child. The server
// also checks the signed-in phone is the one the school invited (phoneRequired, phoneMismatch).
import { useRef, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { ApiError, type ClaimRefusal, type ClaimResult } from '../../../packages/api-client/src/index.ts';
import { api, guardianSession } from './api.ts';
import { useLang } from './lang.tsx';
import { Button, Field, ui } from './ui.tsx';

const REASONS: ClaimRefusal[] = ['invalid', 'expired', 'used', 'cancelled', 'loginDisabled', 'tooManyTries', 'phoneRequired', 'phoneMismatch'];

export function ClaimScreen({ onClaimed, footer }: { onClaimed: (result: ClaimResult) => void; footer?: React.ReactNode }) {
  const { t } = useLang();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ClaimRefusal | 'failed' | null>(null);
  const sending = useRef(false);

  async function submit() {
    if (sending.current || !code.trim()) return;
    sending.current = true; setBusy(true); setProblem(null);
    try {
      onClaimed(await api.claimInvitation(guardianSession('', ''), code));
    } catch (error) {
      const reason = error instanceof ApiError ? (error.body as { reason?: unknown } | null)?.reason : undefined;
      setProblem(REASONS.includes(reason as ClaimRefusal) ? (reason as ClaimRefusal) : 'failed');
    } finally { sending.current = false; setBusy(false); }
  }

  return (
    <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={ui.title}>{t('claim.title')}</Text>
      <Text style={ui.body}>{t('claim.help')}</Text>
      <Field label={t('claim.code')} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false}
        autoComplete="off" maxLength={20} returnKeyType="go" onSubmitEditing={() => void submit()} />
      <Button label={t('claim.submit')} busy={busy} disabled={!code.trim()} onPress={() => void submit()} />
      {problem && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={ui.error}>{t(`claim.${problem}`)}</Text>}
      {footer}
    </ScrollView>
  );
}
