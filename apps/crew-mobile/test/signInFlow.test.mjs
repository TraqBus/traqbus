import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FlowError, parseIdentifier, sendCode, verifyCode } from '../../../packages/api-client/src/signInFlow.ts';

test('parseIdentifier: Indian mobiles in any common form, +country numbers, emails', () => {
  for (const input of ['98765 43210', '09876543210', '+91 98765-43210', '919876543210'])
    assert.deepEqual(parseIdentifier(input), { kind: 'phone', value: '+919876543210' }, input);
  assert.deepEqual(parseIdentifier('+44 7700 900123'), { kind: 'phone', value: '+447700900123' });
  assert.deepEqual(parseIdentifier(' Driver@School.IN '), { kind: 'email', value: 'driver@school.in' });
  for (const bad of ['12345', '5876543210', 'a@b', '', 'abc']) assert.equal(parseIdentifier(bad), null, bad);
});

const ok = async () => ({ error: null });
function fakes({ known = true, signInStatus = 'complete', signUpStatus = 'complete', verifyError = null } = {}) {
  const calls = [];
  const rec = (name, result = ok) => async params => { calls.push([name, params]); return result(); };
  const signIn = {
    status: null,
    create: rec('signIn.create', async () => ({ error: known ? null : { code: 'api_response_error', errors: [{ code: 'form_identifier_not_found' }] } })),
    phoneCode: { sendCode: rec('signIn.phone.send'), verifyCode: rec('signIn.phone.verify', async () => { signIn.status = signInStatus; return { error: verifyError }; }) },
    emailCode: { sendCode: rec('signIn.email.send'), verifyCode: rec('signIn.email.verify', async () => { signIn.status = signInStatus; return { error: verifyError }; }) },
    finalize: rec('signIn.finalize'),
  };
  const signUp = {
    status: null,
    create: rec('signUp.create'),
    verifications: {
      sendPhoneCode: rec('signUp.phone.send'), verifyPhoneCode: rec('signUp.phone.verify', async () => { signUp.status = signUpStatus; return { error: verifyError }; }),
      sendEmailCode: rec('signUp.email.send'), verifyEmailCode: rec('signUp.email.verify', async () => { signUp.status = signUpStatus; return { error: verifyError }; }),
    },
    finalize: rec('signUp.finalize'),
  };
  return { signIn, signUp, calls };
}

test('a known phone signs in with an SMS code and the session is made active', async () => {
  const { signIn, signUp, calls } = fakes();
  const pending = await sendCode(signIn, signUp, { kind: 'phone', value: '+919876543210' });
  assert.equal(pending.mode, 'signIn');
  await verifyCode(signIn, signUp, pending, '12 34 56');
  assert.deepEqual(calls.map(c => c[0]), ['signIn.create', 'signIn.phone.send', 'signIn.phone.verify', 'signIn.finalize']);
  assert.deepEqual(calls[2][1], { code: '123456' });
});

test('an unknown phone signs up instead, with the same code screen', async () => {
  const { signIn, signUp, calls } = fakes({ known: false });
  const pending = await sendCode(signIn, signUp, { kind: 'phone', value: '+919876543210' });
  assert.equal(pending.mode, 'signUp');
  await verifyCode(signIn, signUp, pending, '123456');
  assert.deepEqual(calls.map(c => c[0]), ['signIn.create', 'signUp.create', 'signUp.phone.send', 'signUp.phone.verify', 'signUp.finalize']);
  assert.deepEqual(calls[1][1], { phoneNumber: '+919876543210' });
});

test('email works the same way', async () => {
  const { signIn, signUp, calls } = fakes();
  await verifyCode(signIn, signUp, await sendCode(signIn, signUp, { kind: 'email', value: 'a@b.in' }), '123456');
  assert.deepEqual(calls.map(c => c[0]), ['signIn.create', 'signIn.email.send', 'signIn.email.verify', 'signIn.finalize']);
});

test('a wrong code, and a sign-up the dashboard wants more for, are explained and not finalized', async () => {
  const wrong = fakes({ verifyError: { code: 'api_response_error', errors: [{ code: 'form_code_incorrect' }] } });
  await assert.rejects(verifyCode(wrong.signIn, wrong.signUp, { kind: 'phone', value: '+919876543210', mode: 'signIn' }, '000000'),
    e => e instanceof FlowError && e.problem === 'signin.badCode');
  const more = fakes({ known: false, signUpStatus: 'missing_requirements' });
  await assert.rejects(verifyCode(more.signIn, more.signUp, { kind: 'phone', value: '+919876543210', mode: 'signUp' }, '123456'),
    e => e instanceof FlowError && e.problem === 'signin.notAllowed');
  assert.ok(!more.calls.some(c => c[0] === 'signUp.finalize'));
});

test('a second factor is not offered: refused rather than left half signed in', async () => {
  const { signIn, signUp, calls } = fakes({ signInStatus: 'needs_second_factor' });
  await assert.rejects(verifyCode(signIn, signUp, { kind: 'phone', value: '+919876543210', mode: 'signIn' }, '123456'),
    e => e instanceof FlowError && e.problem === 'signin.notAllowed');
  assert.ok(!calls.some(c => c[0] === 'signIn.finalize'));
});

test('resend sends the code again on the same attempt, without a new sign-in or sign-up', async () => {
  const { resendCode } = await import('../../../packages/api-client/src/signInFlow.ts');
  const a = fakes();
  await resendCode(a.signIn, a.signUp, { kind: 'phone', value: '+919876543210', mode: 'signIn' });
  const b = fakes({ known: false });
  await resendCode(b.signIn, b.signUp, { kind: 'email', value: 'a@b.in', mode: 'signUp' });
  assert.deepEqual([...a.calls, ...b.calls].map(c => c[0]), ['signIn.phone.send', 'signUp.email.send']);
});
