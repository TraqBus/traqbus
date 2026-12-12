// Status and error lines kept as keys, translated when shown, so a language switch re-translates
// them. Never the server's raw error text: a failed request becomes a message chosen by status.
import { ApiError } from '../../../packages/api-client/src/index.ts';
import type { Translate } from '../../../packages/i18n/src/index.ts';
import type { AdminKey } from '../../../packages/i18n/src/admin.ts';

export type Msg = { key: AdminKey; vars?: Record<string, string | number> };
export const msg = (key: AdminKey, vars?: Msg['vars']): Msg => ({ key, vars });
export const show = (t: Translate<AdminKey>, m: Msg | null) => (m ? t(m.key, m.vars) : '');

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
  return error instanceof ApiError ? statusMsg(error.status, conflict) : msg('error.offline');
}
