// Sign in, or sign up the first time, with a one-time code sent to a phone or email (Clerk
// custom flow for @clerk/expo, Core 3: signIn/signUp "future" resources). Kept free of React
// and of Clerk imports so it can be tested with fakes. Which of phone or email actually works is
// set in the Clerk dashboard (ADR 0014); this flow accepts either. Shared by the crew and parent
// native apps (parents sign in by phone only, ADR 0014 option b).

export type Kind = 'phone' | 'email';
export type Identifier = { kind: Kind; value: string };
// Messages the screen shows; keys in both the crew and the guardian catalogs.
export type FlowProblem = 'signin.badPhone' | 'signin.badEmail' | 'signin.badIdentifier' | 'signin.badCode' | 'signin.codeExpired' | 'signin.tooMany' | 'signin.notAllowed' | 'signin.failed';

type ApiErrorLike = { code?: string; status?: number; errors?: { code?: string }[] } | null;
type Result = Promise<{ error: ApiErrorLike }>;
export type SignInLike = {
  status: string | null;
  create(params: { identifier: string }): Result;
  phoneCode: { sendCode(params?: { phoneNumber?: string }): Result; verifyCode(params: { code: string }): Result };
  emailCode: { sendCode(params?: { emailAddress?: string }): Result; verifyCode(params: { code: string }): Result };
  finalize(): Result;
};
export type SignUpLike = {
  status: string | null;
  create(params: { phoneNumber?: string; emailAddress?: string }): Result;
  verifications: {
    sendPhoneCode(): Result; verifyPhoneCode(params: { code: string }): Result;
    sendEmailCode(): Result; verifyEmailCode(params: { code: string }): Result;
  };
  finalize(): Result;
};
export type Pending = Identifier & { mode: 'signIn' | 'signUp' };

export class FlowError extends Error {
  readonly problem: FlowProblem;
  constructor(problem: FlowProblem) { super(problem); this.problem = problem; }
}

// A 10-digit Indian mobile (optionally with 0 or 91 in front) becomes +91XXXXXXXXXX; any other
// number must already be in +country form. Anything with @ is treated as an email.
export function parseIdentifier(input: string): Identifier | null {
  const text = input.trim();
  if (text.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? { kind: 'email', value: text.toLowerCase() } : null;
  const compact = text.replace(/[\s\-().]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return { kind: 'phone', value: compact };
  const indian = compact.match(/^(?:0|91)?([6-9]\d{9})$/);
  return indian ? { kind: 'phone', value: `+91${indian[1]}` } : null;
}

const codesOf = (error: ApiErrorLike) => [error?.code, ...(error?.errors ?? []).map(e => e.code)].filter(Boolean) as string[];

function problemOf(error: ApiErrorLike): FlowProblem {
  const codes = codesOf(error);
  if (codes.includes('form_code_incorrect')) return 'signin.badCode';
  if (codes.some(c => c === 'verification_expired' || c === 'verification_failed')) return 'signin.codeExpired';
  if (error?.status === 429 || codes.includes('too_many_requests')) return 'signin.tooMany';
  if (codes.some(c => c === 'form_param_format_invalid' || c === 'form_identifier_invalid')) return 'signin.badIdentifier';
  if (codes.some(c => c.includes('not_allowed') || c.includes('not_supported') || c === 'form_identifier_not_found')) return 'signin.notAllowed';
  return 'signin.failed';
}

async function check(step: Result): Promise<void> {
  const { error } = await step;
  if (error) throw new FlowError(problemOf(error));
}

// Sends the code. An unknown phone or email starts a sign-up instead (first sign-in of a new
// crew member or parent); the invite code then links the new login to the school.
export async function sendCode(signIn: SignInLike, signUp: SignUpLike, id: Identifier): Promise<Pending> {
  const { error } = await signIn.create({ identifier: id.value });
  if (error && codesOf(error).includes('form_identifier_not_found')) {
    await check(signUp.create(id.kind === 'phone' ? { phoneNumber: id.value } : { emailAddress: id.value }));
    await check(id.kind === 'phone' ? signUp.verifications.sendPhoneCode() : signUp.verifications.sendEmailCode());
    return { ...id, mode: 'signUp' };
  }
  if (error) throw new FlowError(problemOf(error));
  await check(id.kind === 'phone' ? signIn.phoneCode.sendCode({ phoneNumber: id.value }) : signIn.emailCode.sendCode({ emailAddress: id.value }));
  return { ...id, mode: 'signIn' };
}

// Sends the code again for the same attempt (no new sign-in or sign-up).
export async function resendCode(signIn: SignInLike, signUp: SignUpLike, pending: Pending): Promise<void> {
  if (pending.mode === 'signIn') {
    await check(pending.kind === 'phone' ? signIn.phoneCode.sendCode({ phoneNumber: pending.value }) : signIn.emailCode.sendCode({ emailAddress: pending.value }));
  } else {
    await check(pending.kind === 'phone' ? signUp.verifications.sendPhoneCode() : signUp.verifications.sendEmailCode());
  }
}

// Checks the code and makes the new session the active one.
export async function verifyCode(signIn: SignInLike, signUp: SignUpLike, pending: Pending, code: string): Promise<void> {
  const clean = code.replace(/\D/g, '');
  if (pending.mode === 'signIn') {
    await check(pending.kind === 'phone' ? signIn.phoneCode.verifyCode({ code: clean }) : signIn.emailCode.verifyCode({ code: clean }));
    // Anything but complete (a second factor, a new password) is not something this app offers.
    if (signIn.status !== 'complete') throw new FlowError('signin.notAllowed');
    await check(signIn.finalize());
  } else {
    await check(pending.kind === 'phone' ? signUp.verifications.verifyPhoneCode({ code: clean }) : signUp.verifications.verifyEmailCode({ code: clean }));
    // missing_requirements means the Clerk dashboard asks for more (a name, a password) than the
    // code: a setup mistake to fix there, not something the person can do.
    if (signUp.status !== 'complete') throw new FlowError('signin.notAllowed');
    await check(signUp.finalize());
  }
}
