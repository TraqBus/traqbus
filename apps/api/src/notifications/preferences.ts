// A guardian's bus-near lead time for the active school (ADR 0010). GET returns the effective
// value (default when never set); PUT stores one of the allowed options.
import type { Pool } from 'pg';
import type { Authenticate } from '../auth.ts';
import { DEFAULT_LEAD_MIN, LEAD_OPTIONS_MIN } from '../eta/eta.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';

export function alertPreferencesHttp(pool: Pool, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      if (actor.role !== 'guardian') return respond(403, { error: 'Not allowed for this role' });
      if (request.method === 'GET') {
        const { rows } = await pool.query<{ lead_minutes: number }>(
          'SELECT lead_minutes FROM guardian_alert_preferences WHERE school_id = $1 AND guardian_id = $2', [actor.schoolId, actor.userId]);
        return respond(200, { leadMinutes: rows[0]?.lead_minutes ?? DEFAULT_LEAD_MIN, options: LEAD_OPTIONS_MIN, default: DEFAULT_LEAD_MIN });
      }
      if (request.method !== 'PUT') return respond(405, { error: 'Method not allowed' });
      const { leadMinutes } = await readBody(request);
      if (!(LEAD_OPTIONS_MIN as readonly unknown[]).includes(leadMinutes)) throw new TripProblem(400, 'leadMinutes must be one of ' + LEAD_OPTIONS_MIN.join(', '));
      await pool.query(
        `INSERT INTO guardian_alert_preferences (school_id, guardian_id, lead_minutes) VALUES ($1, $2, $3)
         ON CONFLICT (school_id, guardian_id) DO UPDATE SET lead_minutes = EXCLUDED.lead_minutes, updated_at = now()`,
        [actor.schoolId, actor.userId, leadMinutes]);
      return respond(200, { leadMinutes, options: LEAD_OPTIONS_MIN, default: DEFAULT_LEAD_MIN });
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
