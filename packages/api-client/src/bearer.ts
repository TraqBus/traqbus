import { ApiError, type AuthAdapter } from './index.ts';

// Production adapter: any OIDC provider's access token plus the acting school and role,
// which the server re-checks against its own membership table. With no signed-in session
// it fails fast with 401 and sends nothing, so the UI can prompt sign-in.
export function bearerAuth(token: () => Promise<string | null>): AuthAdapter {
  return {
    async headers(session): Promise<Record<string, string>> {
      const value = await token();
      if (!value) throw new ApiError(401, { error: 'Sign-in required' });
      return { authorization: `Bearer ${value}`, 'traqbus-school': session.school, 'traqbus-role': session.role };
    },
  };
}
