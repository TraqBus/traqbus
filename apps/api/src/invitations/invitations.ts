// Invitations and first sign-in (ADR 0014, #134). A dispatcher invites a parent (for one student,
// to the phone the school holds for them) or a crew member (by name). The code is shown once; the
// school passes it on (printed slip or message). The person signs in with the identity provider
// and enters the code: that maps their login to a Traqbus user and grants the membership (and the
// guardian link) in one transaction. Nothing is ever linked on phone number or email alone.
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Authenticate, Claimant, Login } from '../auth.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { TripProblem } from '../trips/postgres.ts';
import { readBody, respond } from '../trips/http.ts';
import { isId } from '../trips/validation.ts';
import { normalizePhone } from '../roster/plan.ts';

export type InviteRole = 'guardian' | 'crew';
export type InviteStatus = 'pending' | 'claimed' | 'expired' | 'revoked';
export type Invitation = {
  id: string; role: InviteRole; studentId: string | null; rosterNumber: string | null; phone: string | null; name: string | null;
  status: InviteStatus; createdAt: string; createdBy: string; expiresAt: string; claimedAt: string | null; revokedAt: string | null;
};
// Why a code was refused, as a stable key the apps translate.
// cancelled: the school cancelled it, sent a newer one, or no longer holds that phone for the student.
// tooManyTries: this login had too many codes refused recently (#194, CLAIM_FAILURE_LIMIT).
// phoneRequired, phoneMismatch: a parent code needs the login's verified phone to be the invited one
// (INVITE_REQUIRE_PHONE). Neither says which number was invited.
export type ClaimRefusal = 'invalid' | 'expired' | 'used' | 'cancelled' | 'loginDisabled' | 'tooManyTries' | 'phoneRequired' | 'phoneMismatch';
export class ClaimProblem extends Error {
  readonly status: number;
  readonly reason: ClaimRefusal;
  readonly retryAfter: number;
  constructor(status: number, reason: ClaimRefusal, retryAfter = 0) {
    super(reason); this.status = status; this.reason = reason; this.retryAfter = retryAfter;
  }
}

// At most this many refused claims per login in the window, then 429 until the oldest ages out.
// Counted per login, never per code, so the answer says nothing about whether a code exists.
export const CLAIM_FAILURE_LIMIT = 5;
export const CLAIM_WINDOW_MINUTES = 15;
const loginHash = (login: Login) => createHash('sha256').update(login.issuer + '\n' + login.subject).digest('hex');

export const INVITE_DAYS = 14;
export const INVITATIONS_PATH = /^\/v1\/invitations(?:\/(claim|bulk)|\/([^/]+)\/(revoke))?$/;
export const BULK_LIMIT = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PHONE = /^\+91[6-9][0-9]{9}$/;

// Crockford base32: no I, L, O or U, so a code read aloud or off paper is hard to get wrong.
// 12 characters are 60 random bits; with the expiry, guessing a live code is not practical.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newCode(): string {
  return [...randomBytes(12)].map(b => ALPHABET[b & 31]).join('');
}
export function formatCode(code: string): string {
  return code.match(/.{4}/g)!.join('-');
}
// Accepts spaces, dashes, lower case and the usual look-alikes (O for 0, I and L for 1).
export function normalizeCode(input: string): string | undefined {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(code) ? code : undefined;
}
// Keyed with a secret kept outside the database (INVITE_CODE_KEY), so a copy of the database
// (a leaked backup) cannot be turned into working codes by trying all 2^60 of them.
const hasher = (key: string) => (code: string) => createHmac('sha256', key).update(code).digest('hex');

const SELECT = `
  SELECT i.id, i.role, i.student_id AS "studentId", s.roster_number AS "rosterNumber", i.phone, i.name,
         CASE WHEN i.claimed_at IS NOT NULL THEN 'claimed' WHEN i.revoked_at IS NOT NULL THEN 'revoked'
              -- Made by a dispatcher the school has since removed: no longer works (see claim).
              WHEN NOT EXISTS (SELECT 1 FROM school_members m WHERE m.school_id = i.school_id AND m.user_id = i.created_by
                AND m.role = 'dispatcher' AND m.revoked_at IS NULL) THEN 'revoked'
              WHEN i.expires_at <= now() THEN 'expired' ELSE 'pending' END AS status,
         i.created_at AS "createdAt", i.created_by AS "createdBy", i.expires_at AS "expiresAt",
         i.claimed_at AS "claimedAt", i.revoked_at AS "revokedAt"
  FROM invitations i
  LEFT JOIN students s ON s.school_id = i.school_id AND s.id = i.student_id`;

function requireDispatcher(actor: SchoolActor) {
  if (actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
}

async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export type CreateInvite = { role: 'guardian'; studentId: string; phone: string; name?: string } | { role: 'crew'; name: string };

export function invitationStore(pool: Pool, codeKey: string, { requirePhone = false } = {}) {
  if (codeKey.length < 32) throw new Error('INVITE_CODE_KEY must be at least 32 characters');
  const hashOf = hasher(codeKey);
  const one = async (schoolId: string, id: string) =>
    (await pool.query<Invitation>(`${SELECT} WHERE i.school_id = $1 AND i.id = $2`, [schoolId, id])).rows[0];
  return {
    // A new parent invite replaces any pending one for the same student and phone (that is "resend").
    async create(actor: SchoolActor, input: CreateInvite): Promise<{ invitation: Invitation; code: string }> {
      requireDispatcher(actor);
      const code = newCode();
      const id = randomUUID();
      await inTransaction(pool, async client => {
        if (input.role === 'guardian') {
          const { rowCount } = await client.query(
            'SELECT 1 FROM guardian_contacts WHERE school_id = $1 AND student_id = $2 AND phone = $3',
            [actor.schoolId, input.studentId, input.phone]);
          if (!rowCount) throw new TripProblem(404, 'No such student and guardian phone in the roster');
          await client.query(
            `UPDATE invitations SET revoked_at = now(), revoked_by = $4
             WHERE school_id = $1 AND student_id = $2 AND phone = $3 AND claimed_at IS NULL AND revoked_at IS NULL`,
            [actor.schoolId, input.studentId, input.phone, actor.userId]);
        }
        await client.query(
          `INSERT INTO invitations (school_id, id, role, student_id, phone, name, code_hash, created_by, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(days => $9))`,
          [actor.schoolId, id, input.role, input.role === 'guardian' ? input.studentId : null, input.role === 'guardian' ? input.phone : null,
            input.name ?? null, hashOf(code), actor.userId, INVITE_DAYS]);
      });
      return { invitation: (await one(actor.schoolId, id))!, code: formatCode(code) };
    },

    // Invite every roster guardian phone (optionally for some students) that has no pending or used
    // invite yet, in one go, so the school office can print or send them all. Codes are returned once;
    // if that response is lost, replacePending cancels the pending ones and issues them again.
    async bulk(actor: SchoolActor, studentIds?: string[], replacePending = false): Promise<{ invites: { invitation: Invitation; code: string }[] }> {
      requireDispatcher(actor);
      const made = await inTransaction(pool, async client => {
        // Phones with a used invite are never reissued; with replacePending, pending ones are.
        const { rows: contacts } = await client.query<{ student_id: string; phone: string }>(
          `SELECT c.student_id, c.phone FROM guardian_contacts c
           WHERE c.school_id = $1 AND ($2::text[] IS NULL OR c.student_id = ANY($2))
             AND NOT EXISTS (SELECT 1 FROM invitations i
               WHERE i.school_id = c.school_id AND i.student_id = c.student_id AND i.phone = c.phone
                 AND i.revoked_at IS NULL AND (i.claimed_at IS NOT NULL OR (NOT $4 AND i.expires_at > now())))
           ORDER BY c.student_id, c.phone LIMIT $3`, [actor.schoolId, studentIds ?? null, BULK_LIMIT, replacePending]);
        if (replacePending && contacts.length) {
          // Cancel exactly the pending invites being reissued, never more than are replaced.
          await client.query(
            `UPDATE invitations i SET revoked_at = now(), revoked_by = $2
             FROM unnest($3::text[], $4::text[]) AS t(student_id, phone)
             WHERE i.school_id = $1 AND i.student_id = t.student_id AND i.phone = t.phone
               AND i.claimed_at IS NULL AND i.revoked_at IS NULL`,
            [actor.schoolId, actor.userId, contacts.map(c => c.student_id), contacts.map(c => c.phone)]);
        }
        const rows = contacts.map(c => ({ ...c, id: randomUUID(), code: newCode() }));
        if (rows.length) {
          await client.query(
            `INSERT INTO invitations (school_id, id, role, student_id, phone, code_hash, created_by, expires_at)
             SELECT $1, id, 'guardian', student_id, phone, hash, $2, now() + make_interval(days => $3)
             FROM unnest($4::uuid[], $5::text[], $6::text[], $7::text[]) AS t(id, student_id, phone, hash)`,
            [actor.schoolId, actor.userId, INVITE_DAYS, rows.map(r => r.id), rows.map(r => r.student_id), rows.map(r => r.phone), rows.map(r => hashOf(r.code))]);
        }
        return rows;
      });
      if (!made.length) return { invites: [] };
      const { rows } = await pool.query<Invitation>(`${SELECT} WHERE i.school_id = $1 AND i.id = ANY($2::uuid[])`, [actor.schoolId, made.map(r => r.id)]);
      const byId = new Map(rows.map(r => [r.id, r]));
      return { invites: made.map(r => ({ invitation: byId.get(r.id)!, code: formatCode(r.code) })) };
    },

    // Pending invites, and everything from the last 30 days.
    async list(actor: SchoolActor): Promise<Invitation[]> {
      requireDispatcher(actor);
      const { rows } = await pool.query<Invitation>(
        `${SELECT}
         WHERE i.school_id = $1 AND ((i.claimed_at IS NULL AND i.revoked_at IS NULL) OR i.created_at > now() - interval '30 days')
         ORDER BY i.created_at DESC LIMIT 3000`, [actor.schoolId]);
      return rows;
    },

    async revoke(actor: SchoolActor, id: string): Promise<Invitation | undefined> {
      requireDispatcher(actor);
      const { rowCount } = await pool.query(
        `UPDATE invitations SET revoked_at = now(), revoked_by = $3
         WHERE school_id = $1 AND id = $2 AND claimed_at IS NULL AND revoked_at IS NULL`, [actor.schoolId, id, actor.userId]);
      const invitation = await one(actor.schoolId, id);
      if (invitation && !rowCount) {
        throw new TripProblem(409, invitation.status === 'claimed'
          ? 'This invite was already used. To remove access, see the remove-access runbook'
          : 'This invite is already cancelled');
      }
      return invitation;
    },

    // Claim a code for this login. Every check and grant happens in one transaction, with the
    // invitation row locked, so a code can be used once even if submitted twice at the same time.
    // Each attempt is first written down as a failure, outside the claim's transaction, and that
    // row is removed again only if the claim works, so parallel guesses all count (#194).
    async claim(login: Login, code: string): Promise<{ schoolId: string; role: InviteRole; studentId: string | null }> {
      if (login.disabled) throw new ClaimProblem(403, 'loginDisabled');
      const who = loginHash(login);
      const inWindow = 'login_hash = $1 AND failed_at >= clock_timestamp() - make_interval(mins => $2)';
      const params = [who, CLAIM_WINDOW_MINUTES];
      await pool.query('DELETE FROM invite_claim_failures WHERE login_hash = $1 AND failed_at < clock_timestamp() - make_interval(mins => $2)', params);
      const { rows: [attempt] } = await pool.query<{ id: string }>('INSERT INTO invite_claim_failures (login_hash) VALUES ($1) RETURNING id', [who]);
      const forget = () => pool.query('DELETE FROM invite_claim_failures WHERE id = $1', [attempt.id]);
      const { rows: [seen] } = await pool.query<{ failures: number }>(
        `SELECT count(*)::int AS failures FROM invite_claim_failures WHERE ${inWindow}`, params);
      if (seen.failures > CLAIM_FAILURE_LIMIT) {
        // A refused attempt is not a guess, so it does not extend the wait.
        await forget();
        const { rows: [wait] } = await pool.query<{ seconds: number | null }>(
          `SELECT greatest(1, ceil(extract(epoch FROM min(failed_at) + make_interval(mins => $2) - clock_timestamp())))::int AS seconds
           FROM invite_claim_failures WHERE ${inWindow}`, params);
        throw new ClaimProblem(429, 'tooManyTries', wait.seconds ?? 1);
      }
      try {
        const granted = await grant(login, code);
        await forget().catch(() => {}); // the claim is committed; a leftover row only ages out
        return granted;
      } catch (error) {
        // Only a refused code counts against the login; a turned-off login or our own error does not.
        if (!(error instanceof ClaimProblem) || error.reason === 'loginDisabled') await forget().catch(() => {});
        throw error;
      }
    },
  };

  async function grant(login: Login, code: string): Promise<{ schoolId: string; role: InviteRole; studentId: string | null }> {
    return inTransaction(pool, async client => {
      const { rows: [inv] } = await client.query<{
        school_id: string; id: string; role: InviteRole; student_id: string | null; phone: string | null; name: string | null;
        claimed: boolean; revoked: boolean; expired: boolean; contact: boolean; creator: boolean;
      }>(
        `SELECT i.school_id, i.id, i.role, i.student_id, i.phone, i.name,
                i.claimed_at IS NOT NULL AS claimed, i.revoked_at IS NOT NULL AS revoked, i.expires_at <= now() AS expired,
                i.role <> 'guardian' OR EXISTS (SELECT 1 FROM guardian_contacts c
                  WHERE c.school_id = i.school_id AND c.student_id = i.student_id AND c.phone = i.phone) AS contact,
                EXISTS (SELECT 1 FROM school_members m WHERE m.school_id = i.school_id AND m.user_id = i.created_by
                  AND m.role = 'dispatcher' AND m.revoked_at IS NULL) AS creator
         FROM invitations i WHERE i.code_hash = $1 FOR UPDATE OF i`, [hashOf(code)]);
      if (!inv) throw new ClaimProblem(404, 'invalid');
      // Before the state checks, so someone with the wrong phone cannot learn whether a code is still live.
      if (requirePhone && inv.role === 'guardian') {
        if (!login.phone) throw new ClaimProblem(403, 'phoneRequired');
        if (normalizePhone(login.phone) !== inv.phone) throw new ClaimProblem(403, 'phoneMismatch');
      }
      if (inv.claimed) throw new ClaimProblem(410, 'used');
      if (inv.revoked) throw new ClaimProblem(410, 'cancelled');
      if (inv.expired) throw new ClaimProblem(410, 'expired');
      // The school has since changed this student's guardian phones: the code went to a number
      // the school no longer holds for them.
      if (!inv.contact) throw new ClaimProblem(410, 'cancelled');
      // Codes made by a dispatcher the school has since removed stop working with them.
      if (!inv.creator) throw new ClaimProblem(410, 'cancelled');

      let userId = login.userId;
      if (login.issuer !== 'fixture') {
        // Map the login (a first sign-in gets a new user; two claims by the same new login at once
        // land on one user), and check it is not detached. FOR SHARE: detaching waits for us.
        if (!userId) {
          await client.query(
            'INSERT INTO identities (issuer, subject, user_id) VALUES ($1, $2, $3) ON CONFLICT (issuer, subject) DO NOTHING',
            [login.issuer, login.subject, randomUUID()]);
        }
        const { rows: [mapped] } = await client.query<{ user_id: string; disabled: boolean }>(
          'SELECT user_id, disabled_at IS NOT NULL AS disabled FROM identities WHERE issuer = $1 AND subject = $2 FOR SHARE',
          [login.issuer, login.subject]);
        if (mapped.disabled) throw new ClaimProblem(403, 'loginDisabled');
        userId = mapped.user_id;
      }
      if (!userId) throw new ClaimProblem(404, 'invalid');
      // Insert-if-missing first, so two first claims by one person at once do not collide.
      await client.query(
        'INSERT INTO school_members (school_id, user_id, role, display_name) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
        [inv.school_id, userId, inv.role, inv.name]);
      const { rows: [member] } = await client.query<{ revoked: boolean }>(
        'SELECT revoked_at IS NOT NULL AS revoked FROM school_members WHERE school_id = $1 AND user_id = $2 AND role = $3 FOR UPDATE',
        [inv.school_id, userId, inv.role]);
      if (member.revoked) {
        // Re-invited after the school removed them: access comes back for this invite only. Their
        // old links to other children are dropped; each needs its own invite again.
        if (inv.role === 'guardian') {
          await client.query('DELETE FROM guardian_links WHERE school_id = $1 AND guardian_id = $2', [inv.school_id, userId]);
          // A re-invite is how a lost phone is replaced: devices registered before the removal stop
          // getting pushes. The apps register the device in use again when they start.
          // All schools: a token is per device, and the lost device must not get any school's pushes.
          await client.query('DELETE FROM push_tokens WHERE user_id = $1', [userId]);
        }
        await client.query(
          'UPDATE school_members SET revoked_at = NULL, display_name = coalesce(display_name, $4) WHERE school_id = $1 AND user_id = $2 AND role = $3',
          [inv.school_id, userId, inv.role, inv.name]);
      }
      if (inv.role === 'guardian') {
        await client.query(
          'INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [inv.school_id, inv.student_id, userId]);
      }
      await client.query(
        'UPDATE invitations SET claimed_at = now(), claimed_by = $3 WHERE school_id = $1 AND id = $2',
        [inv.school_id, inv.id, userId]);
      return { schoolId: inv.school_id, role: inv.role, studentId: inv.student_id };
    });
  }
}
export type InvitationStore = ReturnType<typeof invitationStore>;

function parseCreate(body: Record<string, unknown>): CreateInvite {
  const name = body.name === undefined || body.name === null ? undefined : body.name;
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 80)) {
    throw new TripProblem(400, 'Name must be 1 to 80 characters');
  }
  const trimmed = typeof name === 'string' ? name.trim() : undefined;
  if (body.role === 'guardian') {
    if (!isId(body.studentId)) throw new TripProblem(400, 'Student required');
    if (typeof body.phone !== 'string' || !PHONE.test(body.phone)) throw new TripProblem(400, 'Phone must be +91 followed by 10 digits');
    return { role: 'guardian', studentId: body.studentId, phone: body.phone, ...(trimmed ? { name: trimmed } : {}) };
  }
  if (body.role === 'crew') {
    if (!trimmed) throw new TripProblem(400, 'Name required for a crew invite');
    return { role: 'crew', name: trimmed };
  }
  throw new TripProblem(400, 'Role must be guardian or crew');
}

export function invitationHttp(store: InvitationStore, authenticate: Authenticate, claimant: Claimant, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const m = new URL(request.url).pathname.match(INVITATIONS_PATH);
      if (!m) return respond(404, { error: 'Not found' });
      // Claiming needs only a signed-in login, not a school membership: that is what it grants.
      if (m[1] === 'claim') {
        if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
        const login = await claimant(request);
        if (!login) return respond(401, { error: 'Sign-in required' });
        const { code } = await readBody(request, 1024);
        const normalized = typeof code === 'string' ? normalizeCode(code) : undefined;
        if (!normalized) return respond(400, { error: 'Invite code not valid', reason: 'invalid' });
        return respond(200, await store.claim(login, normalized));
      }
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      if (actor.role !== 'dispatcher') return respond(403, { error: 'Action not allowed' });
      if (m[1] === 'bulk') {
        if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
        const { studentIds, replacePending } = await readBody(request, 262_144);
        if (replacePending !== undefined && typeof replacePending !== 'boolean') throw new TripProblem(400, 'replacePending must be true or false');
        if (studentIds !== undefined && (!Array.isArray(studentIds) || studentIds.length > BULK_LIMIT || !studentIds.every(isId))) {
          throw new TripProblem(400, 'studentIds must be a list of student ids');
        }
        return respond(201, await store.bulk(actor, studentIds as string[] | undefined, replacePending === true));
      }
      if (!m[2]) {
        if (request.method === 'GET') return respond(200, { invitations: await store.list(actor) });
        if (request.method === 'POST') return respond(201, await store.create(actor, parseCreate(await readBody(request))));
        return respond(405, { error: 'Method not allowed' });
      }
      if (!UUID.test(m[2])) return respond(404, { error: 'Not found' });
      if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' });
      const invitation = await store.revoke(actor, m[2]);
      return invitation ? respond(200, { invitation }) : respond(404, { error: 'Not found' });
    } catch (error) {
      if (error instanceof ClaimProblem && error.reason === 'tooManyTries') {
        return Response.json({ error: 'Too many invite codes tried. Wait and try again', reason: error.reason },
          { status: 429, headers: { 'cache-control': 'no-store', 'retry-after': String(error.retryAfter) } });
      }
      if (error instanceof ClaimProblem) return respond(error.status, { error: 'Invite code not accepted', reason: error.reason });
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
