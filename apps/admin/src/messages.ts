// Status and error lines kept as keys, translated when shown, so a language switch re-translates
// them. A failed request becomes a message chosen by status, followed by the server's own reason
// (English, as detail): it often names what is wrong ("Vehicle is unavailable").
import { ApiError } from '../../../packages/api-client/src/index.ts';
import type { Translate } from '../../../packages/i18n/src/index.ts';
import type { AdminKey } from '../../../packages/i18n/src/admin.ts';

export type Msg = { key: AdminKey; vars?: Record<string, string | number>; detail?: string };
export const msg = (key: AdminKey, vars?: Msg['vars']): Msg => ({ key, vars });
export const show = (t: Translate<AdminKey>, m: Msg | null) => (m ? t(m.key, m.vars) + (m.detail ? ` (${m.detail})` : '') : '');

// conflict: the specific wording for a 409 where the screen knows what it means.
export function statusMsg(status: number, conflict?: AdminKey): Msg {
  if (status === 409) return msg(conflict ?? 'error.conflict');
  if (status === 400 || status === 422) return msg('error.invalid');
  if (status === 401) return msg('error.signIn');
  if (status === 403) return msg('error.forbidden');
  if (status === 404) return msg('error.notFound');
  if (status >= 500) return msg('error.server', { status });
  return msg('error.generic', { status });
}

export function errorMsg(error: unknown, conflict?: AdminKey): Msg {
  if (!(error instanceof ApiError)) return msg('error.offline');
  const m = statusMsg(error.status, conflict);
  const detail = serverReason(error);
  // A 409 whose wording the screen chose already says what happened; other statuses add the reason.
  return detail && !(error.status === 409 && conflict) ? { ...m, detail } : m;
}

export function serverReason(error: ApiError): string | undefined {
  const reason = (error.body as { error?: unknown } | null)?.error;
  if (typeof reason !== 'string' || !reason) return undefined;
  return reason.length > 200 ? reason.slice(0, 199) + '…' : reason;
}
