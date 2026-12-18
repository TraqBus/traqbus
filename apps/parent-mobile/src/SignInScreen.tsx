// Mobile number, then the SMS code (ADR 0014 option b: the claim checks this verified phone
// against the invited one). The Clerk steps are shared with the crew app. On success Clerk makes
// the session active and the gate moves on by itself.
import { useSignIn, useSignUp } from '@clerk/expo';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { FlowError, parseIdentifier, resendCode, sendCode, verifyCode, type FlowProblem, type Pending } from '../../../packages/api-client/src/signInFlow.ts';
import { useLang } from './lang.tsx';
import { Button, Field, ui } from './ui.tsx';

const RESEND_AFTER_S = 30;

export function SignInScreen() {
  const { t } = useLang();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<FlowProblem | null>(null);
  const [wait, setWait] = useState(0);
  // One request at a time: a second tap would send a second SMS or reuse a spent code.
  const running = useRef(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(w => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function run(step: () => Promise<void>) {
    if (running.current) return;
    running.current = true; setBusy(true); setProblem(null);
    try { await step(); } catch (error) {
      setProblem(error instanceof FlowError ? error.problem : 'signin.failed');
    } finally { running.current = false; setBusy(false); }
  }

  const send = () => {
    const id = parseIdentifier(input);
    if (!id || id.kind !== 'phone') { setProblem('signin.badPhone'); return; }
    void run(async () => { setPending(await sendCode(signIn, signUp, id)); setCode(''); setWait(RESEND_AFTER_S); });
  };
  const resend = () => {
    if (!pending || wait > 0) return;
    void run(async () => { await resendCode(signIn, signUp, pending); setWait(RESEND_AFTER_S); });
  };
  const verify = () => { if (pending) void run(() => verifyCode(signIn, signUp, pending, code)); };

  return (
    <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={ui.title}>{t('signin.title')}</Text>
      {!pending ? (
        <>
          <Text style={ui.body}>{t('signin.help')}</Text>
          <Field label={t('signin.phone')} value={input} onChangeText={setInput} keyboardType="phone-pad" autoComplete="tel"
            textContentType="telephoneNumber" returnKeyType="send" onSubmitEditing={send} />
          <Button label={t('signin.send')} busy={busy} disabled={!input.trim()} onPress={send} />
        </>
      ) : (
        <>
          <Text style={ui.body}>{t('signin.codeSent', { to: pending.value })}</Text>
          <Field label={t('signin.code')} value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="sms-otp"
            textContentType="oneTimeCode" maxLength={8} returnKeyType="done" onSubmitEditing={verify} />
          <Button label={t('signin.verify')} busy={busy} disabled={!code.trim()} onPress={verify} />
          <Button label={wait > 0 ? t('signin.resendIn', { s: wait }) : t('signin.resend')} tone="quiet" disabled={busy || wait > 0} onPress={resend} />
          <Button label={t('signin.change')} tone="quiet" disabled={busy} onPress={() => { setPending(null); setProblem(null); }} />
        </>
      )}
      {problem && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={ui.error}>{t(problem)}</Text>}
    </ScrollView>
  );
}
