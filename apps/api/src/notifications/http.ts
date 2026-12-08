import type { Pool } from 'pg';
import type { Authenticate } from '../auth.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';

const PLATFORMS = new Set(['ios', 'android', 'web']);
const TOKEN = /^[\x21-\x7e]{1,256}$/;

// PUT registers this device's push token for the signed-in user; DELETE removes it. Apps must
// DELETE on sign-out and before another user signs in on the same phone.
export function pushTokenHttp(pool: Pool, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      if (request.method !== 'PUT' && request.method !== 'DELETE') return respond(405, { error: 'Method not allowed' });
      // Only guardians receive pushes today; staff alerts get their own role check when added.
      if (actor.role !== 'guardian') return respond(403, { error: 'Not allowed for this role' });
      const { token, platform } = await readBody(request);
      if (typeof token !== 'string' || !TOKEN.test(token)) return respond(400, { error: 'Invalid push token' });
      if (request.method === 'DELETE') {
        const { rowCount } = await pool.query('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [token, actor.userId]);
        return respond(200, { removed: (rowCount ?? 0) > 0 });
      }
      if (typeof platform !== 'string' || !PLATFORMS.has(platform)) return respond(400, { error: 'Invalid platform' });
      await pool.query(
        `INSERT INTO push_tokens (token, user_id, platform) VALUES ($1, $2, $3)
         ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, updated_at = now()`,
        [token, actor.userId, platform],
      );
      return respond(200, { registered: true });
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
