// A guardian's bus-near lead time (ADR 0010) and language (#117) for the active school. GET returns
// the effective lead time (default when never set) and the language (null when never chosen, so
// the app asks once). PUT stores either or both; a field left out keeps its value.
import type { Pool } from 'pg';
import type { Authenticate } from '../auth.ts';
import { DEFAULT_LEAD_MIN, LEAD_OPTIONS_MIN } from '../eta/eta.ts';
import { isLang } from '../../../../packages/i18n/src/index.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';

export function alertPreferencesHttp(pool: Pool, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      if (actor.role !== 'guardian') return respond(403, { error: 'Not allowed for this role' });
      const view = (row?: { lead_minutes: number | null; language: string | null }) =>
        respond(200, { leadMinutes: row?.lead_minutes ?? DEFAULT_LEAD_MIN, options: LEAD_OPTIONS_MIN, default: DEFAULT_LEAD_MIN, language: row?.language ?? null });
      if (request.method === 'GET') {
        const { rows } = await pool.query<{ lead_minutes: number | null; language: string | null }>(
          'SELECT lead_minutes, language FROM guardian_alert_preferences WHERE school_id = $1 AND guardian_id = $2', [actor.schoolId, actor.userId]);
        return view(rows[0]);
      }
      if (request.method !== 'PUT') return respond(405, { error: 'Method not allowed' });
      const body = await readBody(request);
      const hasLead = body.leadMinutes !== undefined;
      const hasLang = body.language !== undefined;
      if (!hasLead && !hasLang) throw new TripProblem(400, 'Send leadMinutes, language or both');
      if (hasLead && !(LEAD_OPTIONS_MIN as readonly unknown[]).includes(body.leadMinutes)) throw new TripProblem(400, 'leadMinutes must be one of ' + LEAD_OPTIONS_MIN.join(', '));
      if (hasLang && !isLang(body.language)) throw new TripProblem(400, 'language must be en or hi');
      const { rows } = await pool.query<{ lead_minutes: number | null; language: string | null }>(
        `INSERT INTO guardian_alert_preferences (school_id, guardian_id, lead_minutes, language) VALUES ($1, $2, $3, $4)
         ON CONFLICT (school_id, guardian_id) DO UPDATE SET
           lead_minutes = CASE WHEN $5 THEN EXCLUDED.lead_minutes ELSE guardian_alert_preferences.lead_minutes END,
           language = CASE WHEN $6 THEN EXCLUDED.language ELSE guardian_alert_preferences.language END,
           updated_at = now()
         RETURNING lead_minutes, language`,
        [actor.schoolId, actor.userId, hasLead ? body.leadMinutes : null, hasLang ? body.language : null, hasLead, hasLang]);
      return view(rows[0]);
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
