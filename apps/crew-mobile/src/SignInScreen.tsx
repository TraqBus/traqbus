// Phone or email, then the one-time code (signInFlow.ts does the Clerk steps). On success Clerk
// makes the session active and the gate moves on by itself.
import { useSignIn, useSignUp } from '@clerk/expo';
import { useRef, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { useLang } from './lang.tsx';
import { FlowError, parseIdentifier, sendCode, verifyCode, type FlowProblem, type Pending } from './signInFlow.ts';
import { Button, Field, ui } from './ui.tsx';

export function SignInScreen() {
  const { t } = useLang();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<FlowProblem | null>(null);
  // One request at a time: a second tap would send a second SMS or reuse a spent code.
  const running = useRef(false);

  async function run(step: () => Promise<void>) {
    if (running.current) return;
    running.current = true; setBusy(true); setProblem(null);
    try { await step(); } catch (error) {
      setProblem(error instanceof FlowError ? error.problem : 'signin.failed');
    } finally { running.current = false; setBusy(false); }
  }

  const send = () => {
    const id = parseIdentifier(input);
    if (!id) { setProblem('signin.badIdentifier'); return; }
    void run(async () => { setPending(await sendCode(signIn, signUp, id)); setCode(''); });
  };
  const verify = () => { if (pending) void run(() => verifyCode(signIn, signUp, pending, code)); };

  return (
    <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={ui.title}>{t('signin.title')}</Text>
      {!pending ? (
        <>
          <Text style={ui.body}>{t('signin.help')}</Text>
          <Field label={t('signin.identifier')} value={input} onChangeText={setInput} keyboardType="phone-pad" autoComplete="tel"
            textContentType="telephoneNumber" autoCorrect={false} autoCapitalize="none" returnKeyType="send" onSubmitEditing={send} />
          <Button label={t('signin.send')} busy={busy} disabled={!input.trim()} onPress={send} />
        </>
      ) : (
        <>
          <Text style={ui.body}>{t('signin.codeSent', { to: pending.value })}</Text>
          <Field label={t('signin.code')} value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="sms-otp"
            textContentType="oneTimeCode" maxLength={8} returnKeyType="done" onSubmitEditing={verify} />
          <Button label={t('signin.verify')} busy={busy} disabled={!code.trim()} onPress={verify} />
          <Button label={t('signin.change')} tone="quiet" disabled={busy} onPress={() => { setPending(null); setProblem(null); }} />
        </>
      )}
      {problem && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={ui.error}>{t(problem)}</Text>}
    </ScrollView>
  );
}
