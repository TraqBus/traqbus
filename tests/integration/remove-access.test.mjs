import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { fixtureAuthenticate, oidcAuthenticate, oidcClaimant } from '../../apps/api/src/auth.ts';
import { invitationHttp, invitationStore } from '../../apps/api/src/invitations/invitations.ts';
import { memberHttp, memberStore } from '../../apps/api/src/members/members.ts';
import { dispatchDue } from '../../apps/api/src/notifications/outbox.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const MUM = '+919876543210';
const DAD = '+919812345678';
const KEY = 'test-invite-code-key-0123456789abcdef';
const ISSUER = 'https://idp.test';
const hash = () => randomUUID().replaceAll('-', '').repeat(2);
const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";

// Runs under the production grants (runtime-grants.sql), as the API does.
async function setupAll(t) {
  const { setup, pool } = await runtimeSchema(t);
  const [scheduled, active, done, yesterday] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role, display_name) VALUES
      ('s1','disp','dispatcher','Office'), ('s1','disp_b','dispatcher','Office B'), ('s2','disp2','dispatcher',NULL),
      ('s1','crew1','crew','Ramesh'), ('s1','crew2','crew','Suresh'), ('s1','dad','crew','Vijay'),
      ('s1','mum','guardian',NULL), ('s1','dad','guardian','Vijay'), ('s2','mum','guardian',NULL);
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu1','A-1'), ('s1','stu2','A-2'), ('s2','stu9','B-9');
    INSERT INTO guardian_contacts (school_id, student_id, phone) VALUES ('s1','stu1','${MUM}'), ('s1','stu2','${MUM}'), ('s1','stu1','${DAD}'), ('s2','stu9','${MUM}');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','stu1','mum'), ('s1','stu2','mum'), ('s1','stu1','dad'), ('s2','stu9','mum');
    INSERT INTO trips (school_id, id, crew_id, service_date) VALUES ('s1', '${scheduled}', 'crew1', ${TODAY}), ('s1', '${yesterday}', 'crew1', ${TODAY} - 1);
    INSERT INTO trips (school_id, id, crew_id, service_date, status, capture_session) VALUES ('s1', '${active}', 'crew1', ${TODAY}, 'active', gen_random_uuid());
    INSERT INTO trips (school_id, id, crew_id, service_date, status, capture_session, final_sequence) VALUES ('s1', '${done}', 'crew1', ${TODAY}, 'completed', gen_random_uuid(), 3);
    INSERT INTO trip_students (school_id, trip_id, student_id) VALUES ('s1', '${scheduled}', 'stu1');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('tok-mum', 'mum', 'android'), ('tok-dad', 'dad', 'android')`);
  const invite = (school, role, extra) => setup.query(
    `INSERT INTO invitations (school_id, id, role, student_id, phone, name, code_hash, created_by, expires_at, claimed_at, claimed_by)
     VALUES ($1, gen_random_uuid(), $2, $3, $4, $5, $6, $7, now() + interval '14 days', $8, $9) RETURNING id`,
    [school, role, extra.studentId ?? null, extra.phone ?? null, extra.name ?? null, hash(), school === 's1' ? 'disp' : 'disp2',
      extra.claimedBy ? new Date() : null, extra.claimedBy ?? null]).then(r => r.rows[0].id);
  const inv = {
    mumClaimed: await invite('s1', 'guardian', { studentId: 'stu1', phone: MUM, claimedBy: 'mum' }),
    mumPending: await invite('s1', 'guardian', { studentId: 'stu2', phone: MUM }),
    dadPending: await invite('s1', 'guardian', { studentId: 'stu2', phone: DAD }),
    mumOtherSchool: await invite('s2', 'guardian', { studentId: 'stu9', phone: MUM }),
    rameshPending: await invite('s1', 'crew', { name: ' ramesh ' }),
    sureshPending: await invite('s1', 'crew', { name: 'Suresh' }),
  };
  const { rows: [outbox] } = await setup.query(
    "INSERT INTO notification_outbox (school_id, kind, dedupe_key) VALUES ('s1', 'trip_started', 'x') RETURNING id");
  await setup.query(`INSERT INTO notification_deliveries (outbox_id, token, user_id, data) VALUES
    ($1, 'tok-mum', 'mum', '{}'), ($1, 'tok-dad', 'dad', '{}')`, [outbox.id]);

  const authenticate = fixtureAuthenticate(pool);
  const fail = e => { throw e; };
  const members = memberHttp(memberStore(pool), authenticate, fail);
  const trips = tripHttp(postgresTrips(pool), authenticate, fail);
  const as = (user, school, role) => async (method, path, body) => {
    const handler = path.startsWith('/v1/members') ? members : trips;
    const res = await handler(new Request('http://x' + path, {
      method, body: body && JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-test-user': user, 'x-test-school': school, 'x-test-role': role },
    }));
    return { status: res.status, body: await res.json() };
  };
  const { rows: [{ today }] } = await setup.query(`SELECT to_char(${TODAY}, 'YYYY-MM-DD') AS today`);
  return { setup, pool, as, disp: as('disp', 's1', 'dispatcher'), inv, trip: { scheduled, active, done, yesterday }, today };
}

const remove = (send, user, role, reason = 'Left the school') => send('POST', `/v1/members/${user}/${role}/remove`, { reason });
const restore = (send, user, role) => send('POST', `/v1/members/${user}/${role}/restore`);
const pushes = async setup => (await setup.query('SELECT user_id, status FROM notification_deliveries ORDER BY user_id')).rows.map(d => `${d.user_id}:${d.status}`);

test('remove access: listing, the next read refused, audit, clean-ups and idempotency', async t => {
  const { setup, as, disp, inv, trip, today } = await setupAll(t);
  const tripsToday = `/v1/trips?serviceDate=${today}`;

  // Only dispatchers list or remove; the list is this school's people with what the confirm step shows.
  assert.equal((await as('crew1', 's1', 'crew')('GET', '/v1/members')).status, 403);
  assert.equal((await remove(as('dad', 's1', 'guardian'), 'mum', 'guardian')).status, 403);
  const listed = (await disp('GET', '/v1/members')).body.members;
  assert.deepEqual(listed.map(m => `${m.userId}/${m.role}`).sort(),
    ['crew1/crew', 'crew2/crew', 'dad/crew', 'dad/guardian', 'disp/dispatcher', 'disp_b/dispatcher', 'mum/guardian']);
  const mum = listed.find(m => m.userId === 'mum');
  assert.deepEqual([mum.rosterNumbers, mum.phones, mum.status, mum.removedBy, mum.restorable], [['A-1', 'A-2'], [MUM], 'active', null, false]);
  const crew1 = listed.find(m => m.userId === 'crew1');
  assert.equal(crew1.name, 'Ramesh');
  assert.deepEqual(crew1.openTrips.map(x => x.tripId).sort(), [trip.scheduled, trip.active].sort(), 'running and today or later, not done or past');
  assert.equal(crew1.openTrips.find(x => x.tripId === trip.active).status, 'active');
  assert.deepEqual(listed.filter(m => m.you).map(m => m.userId), ['disp'], 'the asking dispatcher is marked');

  // Before: the parent and the crew member can read their trips.
  assert.equal((await as('mum', 's1', 'guardian')('GET', tripsToday)).status, 200);
  assert.equal((await as('crew1', 's1', 'crew')('GET', tripsToday)).status, 200);

  // Reason required; unknown or other-school people are 404; staff and self are refused.
  assert.equal((await remove(disp, 'mum', 'guardian', '  ')).status, 400);
  assert.equal((await remove(disp, 'mum', 'guardian', 'x'.repeat(201))).status, 400);
  assert.equal((await remove(as('disp2', 's2', 'dispatcher'), 'crew1', 'crew')).status, 404, 'another school\'s crew');
  assert.equal((await remove(disp, 'mum', 'crew')).status, 404, 'a role they do not hold');
  assert.equal((await remove(disp, 'no%20one', 'guardian')).status, 404);
  assert.equal((await remove(disp, 'mum', 'owner')).status, 404);
  assert.equal((await remove(disp, 'disp_b', 'dispatcher')).status, 403, 'office staff are an operator task');
  assert.equal((await remove(disp, 'disp', 'dispatcher')).status, 403);
  assert.equal((await as('disp_b', 's1', 'dispatcher')('GET', '/v1/members')).status, 200, 'still has access');

  // Remove the parent.
  const gone = await remove(disp, 'mum', 'guardian', '  Phone lost  ');
  assert.equal(gone.status, 200);
  assert.deepEqual([gone.body.removed, gone.body.cancelledInvitations], [true, 1]);
  assert.deepEqual([gone.body.member.status, gone.body.member.removedBy, gone.body.member.removeReason, gone.body.member.restorable],
    ['removed', 'disp', 'Phone lost', true]);
  const { rows: [row] } = await setup.query("SELECT revoked_at, revoked_by, revoke_reason FROM school_members WHERE school_id = 's1' AND user_id = 'mum' AND role = 'guardian'");
  assert.ok(row.revoked_at);
  assert.deepEqual([row.revoked_by, row.revoke_reason], ['disp', 'Phone lost']);

  // The very next read is refused; other people and the same person's other school are not touched.
  assert.equal((await as('mum', 's1', 'guardian')('GET', tripsToday)).status, 401);
  assert.equal((await as('dad', 's1', 'guardian')('GET', tripsToday)).status, 200);
  assert.equal((await as('mum', 's2', 'guardian')('GET', tripsToday)).status, 200, 'other school membership stays');

  // Clean-ups: the pending invite to her phone is cancelled (by the dispatcher), others stay.
  const { rows: invites } = await setup.query('SELECT id, revoked_at IS NOT NULL AS revoked, revoked_by FROM invitations');
  const state = Object.fromEntries(invites.map(i => [i.id, i.revoked ? i.revoked_by : 'open']));
  assert.equal(state[inv.mumPending], 'disp');
  assert.equal(state[inv.mumClaimed], 'open', 'a used invite is kept as it was');
  for (const id of [inv.dadPending, inv.mumOtherSchool, inv.rameshPending, inv.sureshPending]) assert.equal(state[id], 'open');
  // Her queued push from this school is not sent; dad's still is. Tokens stay (restore, other school).
  assert.deepEqual(await pushes(setup), ['dad:pending', 'mum:expired']);
  assert.equal((await setup.query("SELECT 1 FROM push_tokens WHERE user_id = 'mum'")).rowCount, 1);

  // Idempotent: a second removal changes nothing, keeps the first audit, and is not an error.
  const again = await remove(as('disp_b', 's1', 'dispatcher'), 'mum', 'guardian', 'Again');
  assert.equal(again.status, 200);
  assert.deepEqual([again.body.removed, again.body.cancelledInvitations, again.body.member.removedBy, again.body.member.removeReason],
    [false, 0, 'disp', 'Phone lost']);
  const after = (await disp('GET', '/v1/members')).body.members;
  assert.equal(after.at(-1).userId, 'mum', 'removed people are listed after active ones');

  // Removing dad's crew role leaves his parent access and his parent pushes alone.
  const dadCrew = await remove(disp, 'dad', 'crew', 'Stopped driving');
  assert.deepEqual([dadCrew.status, dadCrew.body.removed], [200, true]);
  assert.equal((await as('dad', 's1', 'crew')('GET', tripsToday)).status, 401);
  assert.equal((await as('dad', 's1', 'guardian')('GET', tripsToday)).status, 200);
  assert.deepEqual(await pushes(setup), ['dad:pending', 'mum:expired'], 'the crew removal did not expire a parent push');

  // Crew: same-name pending crew codes are cancelled; trips are not changed.
  const crew = await remove(disp, 'crew1', 'crew', 'Left the job');
  assert.equal(crew.status, 200);
  assert.equal(crew.body.cancelledInvitations, 1);
  assert.equal((await as('crew1', 's1', 'crew')('GET', tripsToday)).status, 401);
  assert.equal((await as('crew2', 's1', 'crew')('GET', tripsToday)).status, 200);
  const { rows: inv2 } = await setup.query('SELECT id, revoked_by FROM invitations WHERE id = ANY($1)', [[inv.rameshPending, inv.sureshPending]]);
  assert.deepEqual(Object.fromEntries(inv2.map(i => [i.id, i.revoked_by])), { [inv.rameshPending]: 'disp', [inv.sureshPending]: null });
  assert.equal((await setup.query('SELECT status FROM trips WHERE id = $1', [trip.active])).rows[0].status, 'active');
});

test('remove access: undo within a day brings back full access, audited', async t => {
  const { setup, pool, as, disp, today } = await setupAll(t);
  const tripsToday = `/v1/trips?serviceDate=${today}`;
  const listedMum = async () => (await disp('GET', '/v1/members')).body.members.find(m => m.userId === 'mum' && m.role === 'guardian');

  // Restoring someone active changes nothing; staff and other schools are refused.
  assert.deepEqual([(await restore(disp, 'mum', 'guardian')).body.restored], [false]);
  assert.equal((await restore(disp, 'disp_b', 'dispatcher')).status, 403);
  assert.equal((await restore(as('disp2', 's2', 'dispatcher'), 'crew1', 'crew')).status, 404);
  assert.equal((await restore(as('crew2', 's1', 'crew'), 'mum', 'guardian')).status, 403);

  await remove(disp, 'mum', 'guardian', 'Wrong person');
  assert.equal((await as('mum', 's1', 'guardian')('GET', tripsToday)).status, 401);
  // A colleague undoes it.
  const back = await restore(as('disp_b', 's1', 'dispatcher'), 'mum', 'guardian');
  assert.equal(back.status, 200);
  assert.equal(back.body.restored, true);
  assert.deepEqual([back.body.member.status, back.body.member.removedBy, back.body.member.removeReason, back.body.member.restoredBy],
    ['active', null, null, 'disp_b']);
  assert.ok(back.body.member.restoredAt);
  // Full access: reads work, both children are still linked, the push token still gets pushes.
  assert.equal((await as('mum', 's1', 'guardian')('GET', tripsToday)).status, 200);
  assert.deepEqual((await listedMum()).rosterNumbers, ['A-1', 'A-2']);
  assert.equal((await setup.query("SELECT 1 FROM push_tokens WHERE user_id = 'mum'")).rowCount, 1);
  assert.equal((await restore(disp, 'mum', 'guardian')).body.restored, false, 'idempotent');
  // The row holds the current state; the history keeps both changes with who and why.
  const { rows: history } = await setup.query(
    "SELECT kind, actor, reason, at IS NOT NULL AS dated FROM member_access_events WHERE school_id = 's1' AND user_id = 'mum' AND role = 'guardian' ORDER BY id");
  assert.deepEqual(history, [
    { kind: 'remove', actor: 'disp', reason: 'Wrong person', dated: true },
    { kind: 'restore', actor: 'disp_b', reason: null, dated: true },
  ], 'no-op calls add nothing');
  await assert.rejects(pool.query("UPDATE member_access_events SET reason = 'x'"), /permission denied|append-only/);
  await assert.rejects(pool.query('DELETE FROM member_access_events'), /permission denied|append-only/);
  await assert.rejects(setup.query('DELETE FROM member_access_events'), /append-only/, 'not even the owner');

  // Older than a day, or removed by an operator: a new invite is the way back.
  await remove(disp, 'crew2', 'crew', 'Left');
  await setup.query("UPDATE school_members SET revoked_at = now() - interval '25 hours' WHERE user_id = 'crew2'");
  assert.equal((await disp('GET', '/v1/members')).body.members.find(m => m.userId === 'crew2').restorable, false);
  assert.equal((await restore(disp, 'crew2', 'crew')).status, 409);
  await setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:asha', revoke_reason = 'Asked by phone' WHERE user_id = 'crew1'");
  assert.equal((await restore(disp, 'crew1', 'crew')).status, 409);
  assert.equal((await as('crew1', 's1', 'crew')('GET', tripsToday)).status, 401);
});

test('remove access: two removals of one person at once make one change and one no-op', async t => {
  const { setup, as, disp } = await setupAll(t);
  const results = await Promise.all([remove(disp, 'mum', 'guardian', 'First'), remove(as('disp_b', 's1', 'dispatcher'), 'mum', 'guardian', 'Second')]);
  assert.deepEqual(results.map(r => r.status), [200, 200]);
  assert.deepEqual(results.map(r => r.body.removed).sort(), [false, true]);
  const winner = results.find(r => r.body.removed).body.member;
  const { rows: [row] } = await setup.query("SELECT revoked_by, revoke_reason FROM school_members WHERE school_id = 's1' AND user_id = 'mum' AND role = 'guardian'");
  assert.deepEqual([row.revoked_by, row.revoke_reason], [winner.removedBy, winner.removeReason]);
  assert.equal((await setup.query("SELECT count(*)::int AS n FROM invitations WHERE revoked_at IS NOT NULL")).rows[0].n, 1, 'cancelled once');
  assert.equal((await setup.query("SELECT count(*)::int AS n FROM member_access_events WHERE kind = 'remove'")).rows[0].n, 1, 'one history row');
});

// Lost phone: the parent is removed, then re-invited. With a new login, the old phone stays out and
// its push token gets nothing. With the same login, access comes back for that login wherever it is
// signed in (Traqbus cannot end identity provider sessions; see remove-access.md), but every push
// token registered before is dropped, so the lost phone gets no pushes unless it signs in again.
test('remove access: a lost phone is not revived by a re-invite', async t => {
  const { setup, pool, disp } = await setupAll(t);
  const key = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(key.publicKey)), kid: 'k1', alg: 'RS256' }] });
  const config = { issuer: ISSUER, audience: 'traqbus', jwksUri: 'unused' };
  const token = sub => new SignJWT({ sub }).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(ISSUER).setAudience('traqbus').setExpirationTime('5m').sign(key.privateKey);
  const invitations = invitationHttp(invitationStore(pool, KEY), fixtureAuthenticate(pool), oidcClaimant(pool, config, jwks), e => { throw e; });
  const call = async (path, headers, body) => {
    const res = await invitations(new Request('http://x' + path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }));
    return { status: res.status, body: await res.json() };
  };
  const newCode = async () => (await call('/v1/invitations', { 'x-test-user': 'disp', 'x-test-school': 's1', 'x-test-role': 'dispatcher' },
    { role: 'guardian', studentId: 'stu1', phone: DAD })).body.code;
  const claim = async (sub, code) => call('/v1/invitations/claim', { authorization: `Bearer ${await token(sub)}` }, { code });
  const school = oidcAuthenticate(pool, config, jwks);
  const actingAs = async sub => school(new Request('http://x/', {
    headers: { authorization: `Bearer ${await token(sub)}`, 'traqbus-school': 's1', 'traqbus-role': 'guardian' } }));
  const sent = [];
  const notifier = { send: async messages => { sent.push(...messages.map(m => m.to)); return messages.map(() => ({ ok: true })); } };
  let n = 0;
  const tripStarted = async () => {
    const trip = randomUUID();
    await setup.query(`INSERT INTO trips (school_id, id, crew_id, service_date) VALUES ('s1', $1, 'crew2', ${TODAY});
      INSERT INTO trip_students (school_id, trip_id, student_id) VALUES ('s1', $1, 'stu1')`.replaceAll('$1', `'${trip}'`));
    await setup.query("INSERT INTO notification_outbox (school_id, kind, dedupe_key, trip_id) VALUES ('s1', 'trip_started', $1, $2)", ['lost' + n++, trip]);
    sent.length = 0;
    await dispatchDue(pool, notifier);
    return sent.filter(to => to.startsWith('tok-phone'));
  };

  // The parent signs in on their phone and claims; the phone registers for pushes.
  assert.equal((await claim('phone_login', await newCode())).status, 200);
  const user = (await actingAs('phone_login')).userId;
  await setup.query("INSERT INTO push_tokens (token, user_id, platform) VALUES ('tok-phone-lost', $1, 'android')", [user]);
  assert.deepEqual(await tripStarted(), ['tok-phone-lost']);

  // The phone is lost: the office removes them. The phone is refused and gets no pushes.
  assert.equal((await remove(disp, user, 'guardian', 'Phone lost')).status, 200);
  assert.equal(await actingAs('phone_login'), undefined);
  assert.deepEqual(await tripStarted(), []);

  // Re-invited, claimed with a new login on the new phone: a new user; the old login stays out.
  assert.equal((await claim('new_phone_login', await newCode())).status, 200);
  const fresh = await actingAs('new_phone_login');
  assert.notEqual(fresh.userId, user);
  assert.equal(await actingAs('phone_login'), undefined, 'the lost phone stays out');
  assert.deepEqual(await tripStarted(), [], 'the lost phone gets no pushes');

  // Or claimed with the same login: that login is back, but the lost phone's push token is gone.
  assert.equal((await claim('phone_login', await newCode())).status, 200);
  assert.equal((await actingAs('phone_login'))?.userId, user);
  assert.equal((await setup.query('SELECT 1 FROM push_tokens WHERE user_id = $1', [user])).rowCount, 0);
  assert.deepEqual(await tripStarted(), [], 'no push reaches the lost phone');
});

test('remove access: audit columns are required from now on, old operator rows still load', async t => {
  const { setup } = await setupAll(t);
  // Replays migration 022 over a row revoked before it, as on staging and production.
  await setup.query(`ALTER TABLE school_members DROP CONSTRAINT school_members_revoked_by_set;
    UPDATE school_members SET revoked_at = now() WHERE user_id = 'crew2';
    ALTER TABLE school_members ADD CONSTRAINT school_members_revoked_by_set CHECK (revoked_at IS NULL OR revoked_by IS NOT NULL) NOT VALID`);
  assert.equal((await setup.query("SELECT 1 FROM school_members WHERE user_id = 'crew2' AND revoked_at IS NOT NULL AND revoked_by IS NULL")).rowCount, 1);
  await setup.query("UPDATE school_members SET revoked_at = NULL WHERE user_id = 'crew2'");
  // A new revocation without who and why is refused, so the operator fallback must say both.
  await assert.rejects(setup.query("UPDATE school_members SET revoked_at = now() WHERE user_id = 'crew2'"), /school_members_revoked_by_set/);
  await assert.rejects(setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:asha' WHERE user_id = 'crew2'"), /school_members_revoke_reason_set/);
  await setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:asha', revoke_reason = 'School asked by phone' WHERE user_id = 'crew2'");
});
