// People with access to a school, and removing that access from the school office (ADR 0003,
// .engineering/releases/remove-access.md). The office removes parents and crew; school office staff
// are removed by an operator. Removal sets school_members.revoked_at, so the person's next request
// is refused (auth.ts checks it on every request); who removed them and why are kept on the row. In
// the same transaction it does the runbook's clean-ups: cancels pending invitations the person could
// use to let themselves back in (ADR 0014), and stops pushes already queued for a removed parent.
// Crew trips are not changed; the list shows a crew member's open trips before removal so the
// office can put other crew on them. A removal made in the office can be undone for a day.
import type { Pool, PoolClient } from 'pg';
import type { Authenticate } from '../auth.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { isId } from '../trips/validation.ts';

export const MEMBERS_PATH = /^\/v1\/members(?:\/([^/]+)\/([^/]+)\/(remove|restore))?$/;
const ROLES = new Set(['dispatcher', 'crew', 'guardian']);
export const REASON_MAX = 200;
export const RESTORE_HOURS = 24;

export type OpenTrip = { tripId: string; serviceDate: string; status: 'scheduled' | 'active' };
export type Member = {
  userId: string; role: SchoolActor['role']; name: string | null;
  you: boolean; // the dispatcher asking: the office app has no user id of its own to compare
  // Parents: roll numbers of the linked students, and the phones their invites were sent to.
  rosterNumbers: string[]; phones: string[];
  // Crew: trips running now or scheduled for today or later, shown before removal.
  openTrips: OpenTrip[];
  status: 'active' | 'removed'; removedAt: string | null; removedBy: string | null; removeReason: string | null;
  restoredAt: string | null; restoredBy: string | null;
  // Removed in the office (by a dispatcher of this school) less than RESTORE_HOURS ago: can be undone.
  restorable: boolean;
};
export type Removal = { member: Member; removed: boolean; cancelledInvitations: number };
export type Restoration = { member: Member; restored: boolean };

const RESTORABLE = `m.role <> 'dispatcher' AND m.revoked_at > now() - make_interval(hours => ${RESTORE_HOURS})
  AND EXISTS (SELECT 1 FROM school_members d WHERE d.school_id = m.school_id AND d.user_id = m.revoked_by AND d.role = 'dispatcher')`;

// you: the parameter holding the asking dispatcher's user id.
const select = (you: string) => `
  SELECT m.user_id AS "userId", m.role, m.display_name AS name, m.user_id = ${you} AS you,
         coalesce((SELECT array_agg(s.roster_number ORDER BY s.roster_number COLLATE "C") FROM guardian_links g
                   JOIN students s ON (s.school_id, s.id) = (g.school_id, g.student_id)
                   WHERE m.role = 'guardian' AND g.school_id = m.school_id AND g.guardian_id = m.user_id), '{}') AS "rosterNumbers",
         coalesce((SELECT array_agg(DISTINCT i.phone) FROM invitations i
                   WHERE m.role = 'guardian' AND i.school_id = m.school_id AND i.claimed_by = m.user_id
                     AND i.role = 'guardian'), '{}') AS phones,
         coalesce((SELECT json_agg(json_build_object('tripId', t.id, 'serviceDate', to_char(t.service_date, 'YYYY-MM-DD'), 'status', t.status)
                     ORDER BY t.service_date, t.planned_start NULLS LAST, t.id)
                   FROM trips t WHERE m.role = 'crew' AND t.school_id = m.school_id AND t.crew_id = m.user_id
                     AND (t.status = 'active' OR (t.status = 'scheduled' AND t.service_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date))),
                  '[]') AS "openTrips",
         CASE WHEN m.revoked_at IS NULL THEN 'active' ELSE 'removed' END AS status,
         m.revoked_at AS "removedAt", m.revoked_by AS "removedBy", m.revoke_reason AS "removeReason",
         m.restored_at AS "restoredAt", m.restored_by AS "restoredBy",
         coalesce(${RESTORABLE}, false) AS restorable
  FROM school_members m`;

// One history row per change, in the change's transaction (member_access_events, migration 022).
function event(client: PoolClient, actor: SchoolActor, userId: string, role: SchoolActor['role'], kind: 'remove' | 'restore', reason: string | null) {
  return client.query(
    'INSERT INTO member_access_events (school_id, user_id, role, kind, actor, reason) VALUES ($1, $2, $3, $4, $5, $6)',
    [actor.schoolId, userId, role, kind, actor.userId, reason]);
}

function requireDispatcher(actor: SchoolActor) {
  if (actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
}
// The office removes and restores parents and crew. Staff are an operator task, so a school can
// never lock out its own office (remove-access.md).
function officeMay(actor: SchoolActor, userId: string, role: SchoolActor['role']) {
  requireDispatcher(actor);
  if (role === 'dispatcher') throw new TripProblem(403, 'School office staff are removed and restored by Traqbus support');
  if (userId === actor.userId) throw new TripProblem(409, 'You cannot change your own access');
}

export function memberStore(pool: Pool) {
  // Lock the one membership, run the change, read it back, all in one transaction.
  async function change<T>(actor: SchoolActor, userId: string, role: SchoolActor['role'],
    work: (client: PoolClient, revoked: { at: string | null; restorable: boolean }) => Promise<T>): Promise<(T & { member: Member }) | undefined> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [row] } = await client.query<{ at: string | null; restorable: boolean }>(
        `SELECT m.revoked_at AS at, coalesce(${RESTORABLE}, false) AS restorable FROM school_members m
         WHERE m.school_id = $1 AND m.user_id = $2 AND m.role = $3 FOR UPDATE OF m`, [actor.schoolId, userId, role]);
      if (!row) { await client.query('ROLLBACK'); return undefined; }
      const result = await work(client, row);
      const { rows: [member] } = await client.query<Member>(
        `${select('$4')} WHERE m.school_id = $1 AND m.user_id = $2 AND m.role = $3`, [actor.schoolId, userId, role, actor.userId]);
      await client.query('COMMIT');
      return { ...result, member };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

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
      officeMay(actor, userId, role);
      return change(actor, userId, role, async (client, revoked) => {
        if (revoked.at) return { removed: false, cancelledInvitations: 0 };
        await client.query(
          `UPDATE school_members SET revoked_at = now(), revoked_by = $4, revoke_reason = $5
           WHERE school_id = $1 AND user_id = $2 AND role = $3`, [actor.schoolId, userId, role, actor.userId, reason]);
        await event(client, actor, userId, role, 'remove', reason);
        // Pending invitations they could use to come back. A parent's: any sent to a phone they
        // claimed an invite with. A crew member's: crew invites under the same name, since crew
        // codes are not tied to a phone (names are not unique, so this may cancel a namesake's
        // code; the office makes a new one).
        const { rowCount } = await client.query(
          `UPDATE invitations i SET revoked_at = now(), revoked_by = $3
           WHERE i.school_id = $1 AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.role = $4
             AND CASE WHEN $4 = 'guardian'
               THEN i.phone IN (SELECT c.phone FROM invitations c WHERE c.school_id = $1 AND c.claimed_by = $2 AND c.role = 'guardian')
               ELSE lower(btrim(i.name)) = (SELECT lower(btrim(m.display_name)) FROM school_members m
                 WHERE m.school_id = $1 AND m.user_id = $2 AND m.role = 'crew') END`,
          [actor.schoolId, userId, actor.userId, role]);
        // Pushes go to parents only (outbox.ts), so only a parent's queued pushes from this school
        // are stopped; removing the same person's crew role leaves them alone. Push tokens stay: a
        // restore brings back full access, and the person may be in another school.
        if (role === 'guardian') {
          await client.query(
            `UPDATE notification_deliveries d SET status = 'expired', last_error = 'recipient removed from school'
             FROM notification_outbox o
             WHERE d.outbox_id = o.id AND o.school_id = $1 AND d.user_id = $2 AND d.status = 'pending'`,
            [actor.schoolId, userId]);
        }
        return { removed: true, cancelledInvitations: rowCount ?? 0 };
      });
    },

    // Undo a removal made in the office in the last RESTORE_HOURS: links and push tokens were kept,
    // so access comes back as it was. Invitations cancelled by the removal stay cancelled.
    async restore(actor: SchoolActor, userId: string, role: SchoolActor['role']): Promise<Restoration | undefined> {
      officeMay(actor, userId, role);
      return change(actor, userId, role, async (client, revoked) => {
        if (!revoked.at) return { restored: false };
        if (!revoked.restorable) {
          throw new TripProblem(409, `Only a removal made in the school office in the last ${RESTORE_HOURS} hours can be undone. Send a new invite`);
        }
        await client.query(
          `UPDATE school_members SET revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL, restored_at = now(), restored_by = $4
           WHERE school_id = $1 AND user_id = $2 AND role = $3`, [actor.schoolId, userId, role, actor.userId]);
        // The removal's who and why are cleared on the row; the history keeps them.
        await event(client, actor, userId, role, 'restore', null);
        return { restored: true };
      });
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
      const role = m[2] as SchoolActor['role'];
      if (m[3] === 'restore') {
        const restored = await store.restore(actor, userId, role);
        return restored ? respond(200, restored) : respond(404, { error: 'Not found' });
      }
      const { reason } = await readBody(request, 2048);
      const trimmed = typeof reason === 'string' ? reason.trim() : '';
      if (!trimmed || trimmed.length > REASON_MAX) throw new TripProblem(400, `Reason required, 1 to ${REASON_MAX} characters`);
      const removal = await store.remove(actor, userId, role, trimmed);
      return removal ? respond(200, removal) : respond(404, { error: 'Not found' });
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
