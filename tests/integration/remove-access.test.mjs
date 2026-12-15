import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { memberHttp, memberStore } from '../../apps/api/src/members/members.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const MUM = '+919876543210';
const DAD = '+919812345678';
const hash = () => randomUUID().replaceAll('-', '').repeat(2);
const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";

// Runs under the production grants (runtime-grants.sql), as the API does.
async function setupAll(t) {
  const { setup, pool } = await runtimeSchema(t);
  const [scheduled, active, done, yesterday] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role, display_name) VALUES
      ('s1','disp','dispatcher','Office'), ('s1','disp_b','dispatcher','Office B'), ('s2','disp2','dispatcher',NULL),
      ('s1','crew1','crew','Ramesh'), ('s1','crew2','crew','Suresh'),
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
  return { setup, as, disp: as('disp', 's1', 'dispatcher'), inv, trip: { scheduled, active, done, yesterday }, today };
}

const remove = (send, user, role, reason = 'Left the school') => send('POST', `/v1/members/${user}/${role}/remove`, { reason });

test('remove access: listing, the next read refused, audit, clean-ups and idempotency', async t => {
  const { setup, as, disp, inv, trip, today } = await setupAll(t);
  const tripsToday = `/v1/trips?serviceDate=${today}`;

  // Only dispatchers list or remove; the list is this school's people with their links.
  assert.equal((await as('crew1', 's1', 'crew')('GET', '/v1/members')).status, 403);
  assert.equal((await remove(as('dad', 's1', 'guardian'), 'mum', 'guardian')).status, 403);
  const listed = (await disp('GET', '/v1/members')).body.members;
  assert.deepEqual(listed.map(m => `${m.userId}/${m.role}`).sort(),
    ['crew1/crew', 'crew2/crew', 'dad/guardian', 'disp/dispatcher', 'disp_b/dispatcher', 'mum/guardian']);
  const mum = listed.find(m => m.userId === 'mum');
  assert.deepEqual([mum.rosterNumbers, mum.phones, mum.status, mum.removedBy], [['A-1', 'A-2'], [MUM], 'active', null]);
  assert.equal(listed.find(m => m.userId === 'crew1').name, 'Ramesh');
  assert.deepEqual(listed.filter(m => m.you).map(m => m.userId), ['disp'], 'the asking dispatcher is marked');

  // Before: the parent and the crew member can read their trips.
  assert.equal((await as('mum', 's1', 'guardian')('GET', tripsToday)).status, 200);
  assert.equal((await as('crew1', 's1', 'crew')('GET', tripsToday)).status, 200);

  // Reason required; unknown or other-school people are 404; self-removal is refused.
  assert.equal((await remove(disp, 'mum', 'guardian', '  ')).status, 400);
  assert.equal((await remove(disp, 'mum', 'guardian', 'x'.repeat(201))).status, 400);
  assert.equal((await remove(disp, 'disp2', 'dispatcher')).status, 404, 'another school\'s dispatcher');
  assert.equal((await remove(as('disp2', 's2', 'dispatcher'), 'crew1', 'crew')).status, 404, 'another school\'s crew');
  assert.equal((await remove(disp, 'mum', 'crew')).status, 404, 'a role they do not hold');
  assert.equal((await remove(disp, 'no%20one', 'guardian')).status, 404);
  assert.equal((await remove(disp, 'mum', 'owner')).status, 404);
  const self = await remove(disp, 'disp', 'dispatcher');
  assert.equal(self.status, 409);
  assert.equal((await as('disp', 's1', 'dispatcher')('GET', '/v1/members')).status, 200, 'still has access');

  // Remove the parent.
  const gone = await remove(disp, 'mum', 'guardian', '  Phone lost  ');
  assert.equal(gone.status, 200);
  assert.deepEqual([gone.body.removed, gone.body.cancelledInvitations, gone.body.openTrips], [true, 1, []]);
  assert.deepEqual([gone.body.member.status, gone.body.member.removedBy, gone.body.member.removeReason], ['removed', 'disp', 'Phone lost']);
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
  // Her queued push from this school is not sent; dad's still is. Tokens stay (she has another school).
  const { rows: deliveries } = await setup.query('SELECT user_id, status FROM notification_deliveries ORDER BY user_id');
  assert.deepEqual(deliveries.map(d => `${d.user_id}:${d.status}`), ['dad:pending', 'mum:expired']);
  assert.equal((await setup.query("SELECT 1 FROM push_tokens WHERE user_id = 'mum'")).rowCount, 1);

  // Idempotent: a second removal changes nothing, keeps the first audit, and is not an error.
  const again = await remove(as('disp_b', 's1', 'dispatcher'), 'mum', 'guardian', 'Again');
  assert.equal(again.status, 200);
  assert.deepEqual([again.body.removed, again.body.cancelledInvitations, again.body.member.removedBy, again.body.member.removeReason],
    [false, 0, 'disp', 'Phone lost']);
  const after = (await disp('GET', '/v1/members')).body.members;
  assert.equal(after.find(m => m.userId === 'mum').status, 'removed');
  assert.equal(after.at(-1).userId, 'mum', 'removed people are listed after active ones');

  // Crew: same-name pending crew codes are cancelled; open trips today and later are reported, not changed.
  const crew = await remove(disp, 'crew1', 'crew', 'Left the job');
  assert.equal(crew.status, 200);
  assert.equal(crew.body.cancelledInvitations, 1);
  assert.deepEqual(crew.body.openTrips.map(x => x.tripId).sort(), [trip.scheduled, trip.active].sort());
  assert.equal((await as('crew1', 's1', 'crew')('GET', tripsToday)).status, 401);
  assert.equal((await as('crew2', 's1', 'crew')('GET', tripsToday)).status, 200);
  const { rows: inv2 } = await setup.query('SELECT id, revoked_by FROM invitations WHERE id = ANY($1)', [[inv.rameshPending, inv.sureshPending]]);
  assert.deepEqual(Object.fromEntries(inv2.map(i => [i.id, i.revoked_by])), { [inv.rameshPending]: 'disp', [inv.sureshPending]: null });
  const { rows: tripRows } = await setup.query("SELECT status FROM trips WHERE id = $1", [trip.active]);
  assert.equal(tripRows[0].status, 'active');

  // Another dispatcher can be removed (only an operator restores staff).
  const staff = await remove(disp, 'disp_b', 'dispatcher', 'Moved school');
  assert.deepEqual([staff.status, staff.body.removed], [200, true]);
  assert.equal((await as('disp_b', 's1', 'dispatcher')('GET', '/v1/members')).status, 401);
});

test('remove access: audit columns are required from now on, old operator rows still load', async t => {
  const { setup } = await setupAll(t);
  // A row revoked by the old runbook (no revoked_by) is valid and can still be restored by an invite.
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
