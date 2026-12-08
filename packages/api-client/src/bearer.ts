import type { AuthAdapter } from './index.ts';

// Production adapter: any OIDC provider's access token plus the acting school and role,
// which the server re-checks against its own membership table.
export function bearerAuth(token: () => Promise<string | null>): AuthAdapter {
  return {
    async headers(session): Promise<Record<string, string>> {
      const value = await token();
      return value ? { authorization: `Bearer ${value}`, 'traqbus-school': session.school, 'traqbus-role': session.role } : {};
    },
  };
}
