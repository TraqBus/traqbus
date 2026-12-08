import type { AuthAdapter } from './index.ts';

// Development only. Import it behind import.meta.env.DEV so the bundler drops it from
// production builds; the server also refuses fixture auth under NODE_ENV=production.
export const fixtureAuth: AuthAdapter = {
  async headers(session) {
    return { 'x-test-user': session.user, 'x-test-school': session.school, 'x-test-role': session.role };
  },
};
