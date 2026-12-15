// People with access to a school, and removing that access from the school office (ADR 0003,
// .engineering/releases/remove-access.md). Removal sets school_members.revoked_at, so the person's
// next request is refused (auth.ts checks it on every request); who removed them and why are kept
// on the row. In the same transaction it does the runbook's clean-ups: cancels pending invitations
// the person could use to let themselves back in (ADR 0014), and stops pushes already queued for
// them from this school. Crew trips are not changed; the answer lists the crew member's open
// trips so the office can put other crew on them.
import type { Pool } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { isId } from '../trips/validation.ts';

export const MEMBERS_PATH = /^\/v1\/members(?:\/([^/]+)\/([^/]+)\/(remove))?$/;
const ROLES = new Set(['dispatcher', 'crew', 'guardian']);
export const REASON_MAX = 200;

export type Member = {
  userId: string; role: SchoolActor['role']; name: string | null;
  you: boolean; // the dispatcher asking: the office app has no user id of its own to compare
  // Guardians: roll numbers of the linked students, and the phones their invites were sent to.
  rosterNumbers: string[]; phones: string[];
  status: 'active' | 'removed'; removedAt: string | null; removedBy: string | null; removeReason: string | null;
};
export type OpenTrip = { tripId: string; serviceDate: string; status: 'scheduled' | 'active' };
export type Removal = { member: Member; removed: boolean; cancelledInvitations: number; openTrips: OpenTrip[] };

// you: the parameter holding the asking dispatcher's user id.
const select = (you: string) => `
  SELECT m.user_id AS "userId", m.role, m.display_name AS name, m.user_id = ${you} AS you,
         coalesce((SELECT array_agg(s.roster_number ORDER BY s.roster_number COLLATE "C") FROM guardian_links g
                   JOIN students s ON (s.school_id, s.id) = (g.school_id, g.student_id)
                   WHERE m.role = 'guardian' AND g.school_id = m.school_id AND g.guardian_id = m.user_id), '{}') AS "rosterNumbers",
         coalesce((SELECT array_agg(DISTINCT i.phone) FROM invitations i
                   WHERE m.role = 'guardian' AND i.school_id = m.school_id AND i.claimed_by = m.user_id
                     AND i.role = 'guardian'), '{}') AS phones,
         CASE WHEN m.revoked_at IS NULL THEN 'active' ELSE 'removed' END AS status,
         m.revoked_at AS "removedAt", m.revoked_by AS "removedBy", m.revoke_reason AS "removeReason"
  FROM school_members m`;

function requireDispatcher(actor: SchoolActor) {
  if (actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
}

export function memberStore(pool: Pool) {
  return {
    // Active people first, then removed ones (newest removal first), so the office sees both.
    async list(actor: SchoolActor): Promise<Member[]> {
      requireDispatcher(actor);
      const { rows } = await pool.query<Member>(
        `${select('$2')} WHERE m.school_id = $1
         ORDER BY m.revoked_at IS NOT NULL, m.revoked_at DESC, m.role, m.display_name NULLS LAST, m.user_id LIMIT 5000`,
        [actor.schoolId, actor.userId]);
      return rows;
    },

    // Idempotent: removing someone already removed changes nothing and reports removed: false.
    async remove(actor: SchoolActor, userId: string, role: SchoolActor['role'], reason: string): Promise<Removal | undefined> {
      requireDispatcher(actor);
      if (userId === actor.userId) throw new TripProblem(409, 'You cannot remove your own access');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: [row] } = await client.query<{ revoked: boolean }>(
          `SELECT revoked_at IS NOT NULL AS revoked FROM school_members
           WHERE school_id = $1 AND user_id = $2 AND role = $3 FOR UPDATE`, [actor.schoolId, userId, role]);
        if (!row) { await client.query('ROLLBACK'); return undefined; }
        let cancelled = 0;
        if (!row.revoked) {
          await client.query(
            `UPDATE school_members SET revoked_at = now(), revoked_by = $4, revoke_reason = $5
             WHERE school_id = $1 AND user_id = $2 AND role = $3`, [actor.schoolId, userId, role, actor.userId, reason]);
          // Pending invitations they could use to come back. A parent's: any sent to a phone they
          // claimed an invite with. A crew member's: crew invites under the same name, since crew
          // codes are not tied to a phone (names are not unique, so this may cancel a namesake's
          // code; the office makes a new one). A removed dispatcher's own codes already stop working.
          if (role !== 'dispatcher') {
            const { rowCount } = await client.query(
              `UPDATE invitations i SET revoked_at = now(), revoked_by = $3
               WHERE i.school_id = $1 AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.role = $4
                 AND CASE WHEN $4 = 'guardian'
                   THEN i.phone IN (SELECT c.phone FROM invitations c WHERE c.school_id = $1 AND c.claimed_by = $2 AND c.role = 'guardian')
                   ELSE lower(btrim(i.name)) = (SELECT lower(btrim(m.display_name)) FROM school_members m
                     WHERE m.school_id = $1 AND m.user_id = $2 AND m.role = 'crew') END`,
              [actor.schoolId, userId, actor.userId, role]);
            cancelled = rowCount ?? 0;
          }
          // Pushes from this school already queued for them are not sent. Their push tokens stay:
          // tokens belong to the person, who may still be a member of another school or role.
          await client.query(
            `UPDATE notification_deliveries d SET status = 'expired', last_error = 'recipient removed from school'
             FROM notification_outbox o
             WHERE d.outbox_id = o.id AND o.school_id = $1 AND d.user_id = $2 AND d.status = 'pending'`,
            [actor.schoolId, userId]);
        }
        const { rows: [member] } = await client.query<Member>(
          `${select('$4')} WHERE m.school_id = $1 AND m.user_id = $2 AND m.role = $3`, [actor.schoolId, userId, role, actor.userId]);
        const { rows: openTrips } = role !== 'crew' ? { rows: [] } : await client.query<OpenTrip>(
          `SELECT id AS "tripId", to_char(service_date, 'YYYY-MM-DD') AS "serviceDate", status FROM trips
           WHERE school_id = $1 AND crew_id = $2
             AND (status = 'active' OR (status = 'scheduled' AND service_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date))
           ORDER BY service_date, planned_start NULLS LAST, id LIMIT 100`, [actor.schoolId, userId]);
        await client.query('COMMIT');
        return { member, removed: !row.revoked, cancelledInvitations: cancelled, openTrips };
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
export type MemberStore = ReturnType<typeof memberStore>;

export function memberHttp(store: MemberStore, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const m = new URL(request.url).pathname.match(MEMBERS_PATH);
      if (!m) return respond(404, { error: 'Not found' });
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      if (actor.role !== 'dispatcher') return respond(403, { error: 'Action not allowed' });
      if (!m[1]) {
        if (request.method !== 'GET') return respond(405, { error: 'Method not allowed' });
        return respond(200, { members: await store.list(actor) });
      }
      const userId = m[1];
      if (!isId(userId) || !ROLES.has(m[2])) return respond(404, { error: 'Not found' });
      if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
      const { reason } = await readBody(request, 2048);
      const trimmed = typeof reason === 'string' ? reason.trim() : '';
      if (!trimmed || trimmed.length > REASON_MAX) throw new TripProblem(400, `Reason required, 1 to ${REASON_MAX} characters`);
      const removal = await store.remove(actor, userId, m[2] as SchoolActor['role'], trimmed);
      return removal ? respond(200, removal) : respond(404, { error: 'Not found' });
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
