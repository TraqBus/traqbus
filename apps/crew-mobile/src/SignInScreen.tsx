// Phone or email, then the one-time code (packages/api-client signInFlow.ts does the Clerk steps). On success Clerk
// makes the session active and the gate moves on by itself.
import { useSignIn, useSignUp } from '@clerk/expo';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLang } from './lang.tsx';
import { FlowError, parseIdentifier, resendCode, sendCode, verifyCode, type FlowProblem, type Kind, type Pending } from '../../../packages/api-client/src/signInFlow.ts';
import { color, radius, space, type } from './theme.ts';
import { Button, Field, ui } from './ui.tsx';

const RESEND_AFTER_S = 30;

export function SignInScreen() {
  const { t } = useLang();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  // Phone first (most crew); email gets its own keyboard, since a phone pad has no @.
  const [kind, setKind] = useState<Kind>('phone');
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
    if (!id || id.kind !== kind) { setProblem(kind === 'phone' ? 'signin.badPhone' : 'signin.badEmail'); return; }
    void run(async () => { setPending(await sendCode(signIn, signUp, id)); setCode(''); setWait(RESEND_AFTER_S); });
  };
  const resend = () => {
    if (!pending || wait > 0) return;
    void run(async () => { await resendCode(signIn, signUp, pending); setWait(RESEND_AFTER_S); });
  };
  const verify = () => { if (pending) void run(() => verifyCode(signIn, signUp, pending, code)); };
  const choose = (next: Kind) => { setKind(next); setInput(''); setProblem(null); };

  return (
    <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={ui.title}>{t('signin.title')}</Text>
      {!pending ? (
        <>
          <Text style={ui.body}>{t('signin.help')}</Text>
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: space(1) }}>
            {(['phone', 'email'] as const).map(k => (
              <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: kind === k }} onPress={() => choose(k)}
                style={{ minHeight: 44, paddingHorizontal: space(2), justifyContent: 'center', borderRadius: radius.pill, backgroundColor: kind === k ? color.accent : color.raised }}>
                <Text style={{ color: kind === k ? color.accentText : color.text, fontSize: type.small, fontWeight: '700' }}>{t(k === 'phone' ? 'signin.phone' : 'signin.email')}</Text>
              </Pressable>
            ))}
          </View>
          {kind === 'phone' ? (
            <Field key="phone" label={t('signin.phone')} value={input} onChangeText={setInput} keyboardType="phone-pad" autoComplete="tel"
              textContentType="telephoneNumber" returnKeyType="send" onSubmitEditing={send} />
          ) : (
            <Field key="email" label={t('signin.email')} value={input} onChangeText={setInput} keyboardType="email-address" autoComplete="email"
              textContentType="emailAddress" autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={send} />
          )}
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
