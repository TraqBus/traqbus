import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { fixtureAuthenticate, oidcAuthenticate, oidcClaimant, membershipsFor } from '../../apps/api/src/auth.ts';
import { invitationHttp, invitationStore, normalizeCode } from '../../apps/api/src/invitations/invitations.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const ISSUER = 'https://idp.test';
const MUM = '+919876543210';
const DAD = '+919812345678';
const KEY = 'test-invite-code-key-0123456789abcdef';

async function setupAll(t, options) {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s2','disp2','dispatcher'), ('s1','crewx','crew');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu1','A-1'), ('s1','stu2','A-2'), ('s2','stu9','B-9');
    INSERT INTO guardian_contacts (school_id, student_id, phone) VALUES ('s1','stu1','${MUM}'), ('s1','stu1','${DAD}'), ('s1','stu2','${MUM}'), ('s2','stu9','${MUM}')`);
  const key = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(key.publicKey)), kid: 'k1', alg: 'RS256' }] });
  const config = { issuer: ISSUER, audience: 'traqbus', jwksUri: 'unused', phoneClaim: 'phone_number' };
  const token = (sub, claims = {}) => new SignJWT({ sub, ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(ISSUER).setAudience('traqbus').setExpirationTime('5m').sign(key.privateKey);
  const handler = invitationHttp(invitationStore(pool, KEY, options), fixtureAuthenticate(pool), oidcClaimant(pool, config, jwks), e => { throw e; });
  const send = async (method, path, headers, body) => {
    const res = await handler(new Request('http://x' + path, {
      method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers },
    }));
    return { status: res.status, body: await res.json(), retryAfter: res.headers.get('retry-after') };
  };
  const as = (user, school, role) => (method, path, body) =>
    send(method, path, { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role }, body);
  const claim = async (sub, code, claims) => send('POST', '/v1/invitations/claim', { authorization: `Bearer ${await token(sub, claims)}` }, { code });
  const school = oidcAuthenticate(pool, config, jwks);
  const actingAs = async (sub, schoolId, role) => school(new Request('http://x/', {
    headers: { authorization: `Bearer ${await token(sub)}`, 'traqbus-school': schoolId, 'traqbus-role': role } }));
  return { setup, pool, disp: as('disp', 's1', 'dispatcher'), as, claim, actingAs, send, token };
}

test('invitations: a parent claims a code and gets exactly that student, once', async t => {
  const { setup, pool, disp, as, claim, actingAs, send } = await setupAll(t);

  // Only dispatchers; only students and phones the roster holds; crew invites need a name.
  assert.equal((await as('crewx', 's1', 'crew')('POST', '/v1/invitations', { role: 'crew', name: 'Ramesh' })).status, 403);
  assert.equal((await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu1', phone: '+919999999999' })).status, 404);
  assert.equal((await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu9', phone: MUM })).status, 404, 'another school\'s student');
  assert.equal((await disp('POST', '/v1/invitations', { role: 'crew' })).status, 400);
  assert.equal((await disp('POST', '/v1/invitations', { role: 'dispatcher', name: 'X' })).status, 400, 'no dispatcher invites here');
  assert.equal((await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu1', phone: '9876543210' })).status, 400);

  const made = await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu1', phone: MUM, name: 'Asha (mother)' });
  assert.equal(made.status, 201);
  const { invitation, code } = made.body;
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.deepEqual([invitation.role, invitation.studentId, invitation.rosterNumber, invitation.phone, invitation.name, invitation.status, invitation.createdBy],
    ['guardian', 'stu1', 'A-1', MUM, 'Asha (mother)', 'pending', 'disp']);
  const { rows: [stored] } = await setup.query('SELECT code_hash FROM invitations WHERE id = $1', [invitation.id]);
  assert.equal(stored.code_hash, createHmac('sha256', KEY).update(code.replaceAll('-', '')).digest('hex'), 'only a keyed hash is stored');
  assert.throws(() => invitationStore(pool, 'short'), /at least 32/);
  const listed = (await disp('GET', '/v1/invitations')).body.invitations;
  assert.deepEqual(listed.map(i => i.id), [invitation.id]);
  assert.equal(JSON.stringify(listed).includes(code.slice(0, 4) + '-'), false, 'the list never shows the code');
  assert.deepEqual((await as('disp2', 's2', 'dispatcher')('GET', '/v1/invitations')).body.invitations, [], 'school-scoped');

  // Claiming needs a valid sign-in; bad and unknown codes are refused with a reason.
  assert.equal((await send('POST', '/v1/invitations/claim', {}, { code })).status, 401);
  assert.deepEqual((await claim('user_mum', 'not a code')).body.reason, 'invalid');
  const unknown = await claim('user_mum', '0000-0000-0000');
  assert.deepEqual([unknown.status, unknown.body.reason], [404, 'invalid']);
  assert.equal(await actingAs('user_mum', 's1', 'guardian'), undefined, 'no access before claiming');

  // Lower case and look-alikes are accepted.
  const typed = code.toLowerCase().replaceAll('0', 'o').replaceAll('-', ' ');
  assert.equal(normalizeCode(typed), code.replaceAll('-', ''));
  const ok = await claim('user_mum', typed);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { schoolId: 's1', role: 'guardian', studentId: 'stu1' });
  const actor = await actingAs('user_mum', 's1', 'guardian');
  assert.equal(actor?.role, 'guardian', 'the login now acts as a guardian of s1');
  const { rows: links } = await setup.query('SELECT school_id, student_id FROM guardian_links WHERE guardian_id = $1', [actor.userId]);
  assert.deepEqual(links, [{ school_id: 's1', student_id: 'stu1' }], 'linked to that one student only');
  assert.notEqual(actor.userId, 'user_mum', 'the Traqbus user id is ours, not the provider subject');
  assert.deepEqual(await membershipsFor(pool, actor.userId), [{ schoolId: 's1', role: 'guardian', schoolName: null }]);
  assert.equal(await actingAs('user_mum', 's1', 'crew'), undefined);

  // Single use, for anyone.
  assert.deepEqual([(await claim('user_mum', code)).status, (await claim('someone_else', code)).body.reason], [410, 'used']);
  assert.equal((await disp('GET', '/v1/invitations')).body.invitations[0].status, 'claimed');
  const late = await disp('POST', `/v1/invitations/${invitation.id}/revoke`);
  assert.equal(late.status, 409, 'a used invite is not revoked here; removing access is the runbook');

  // A second child for the same parent: same login, same user, one more link.
  const second = (await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu2', phone: MUM })).body.code;
  assert.equal((await claim('user_mum', second)).status, 200);
  const { rows: both } = await setup.query('SELECT student_id FROM guardian_links WHERE guardian_id = $1 ORDER BY student_id', [actor.userId]);
  assert.deepEqual(both.map(r => r.student_id), ['stu1', 'stu2']);
  assert.equal((await setup.query("SELECT count(*)::int AS n FROM identities WHERE subject = 'user_mum'")).rows[0].n, 1);

  // The record is kept: no delete, no rewriting a used invite.
  await assert.rejects(setup.query('DELETE FROM invitations WHERE id = $1', [invitation.id]), /kept/);
  await assert.rejects(setup.query("UPDATE invitations SET claimed_by = 'x' WHERE id = $1", [invitation.id]), /final/);
});

test('invitations: resend, revoke, expiry, roster change, disabled logins, re-invite, crew', async t => {
  const { setup, pool, disp, as, claim, actingAs } = await setupAll(t);
  const make = async body => (await disp('POST', '/v1/invitations', body)).body;

  // Resend: a new invite for the same student and phone cancels the pending one.
  const first = await make({ role: 'guardian', studentId: 'stu1', phone: DAD });
  const resent = await make({ role: 'guardian', studentId: 'stu1', phone: DAD });
  assert.deepEqual([(await claim('user_dad', first.code)).status, (await claim('user_dad', first.code)).body.reason], [410, 'cancelled']);
  const statuses = Object.fromEntries((await disp('GET', '/v1/invitations')).body.invitations.map(i => [i.id, i.status]));
  assert.deepEqual([statuses[first.invitation.id], statuses[resent.invitation.id]], ['revoked', 'pending']);

  // Revoke a pending invite.
  const revoked = await disp('POST', `/v1/invitations/${resent.invitation.id}/revoke`);
  assert.equal(revoked.body.invitation.status, 'revoked');
  assert.equal((await claim('user_dad', resent.code)).body.reason, 'cancelled');
  assert.equal((await disp('POST', `/v1/invitations/${resent.invitation.id}/revoke`)).status, 409);

  // Expired: shown as expired, refused with that reason.
  const old = await make({ role: 'guardian', studentId: 'stu1', phone: DAD });
  await setup.query('ALTER TABLE invitations DISABLE TRIGGER invitations_keep_record');
  await setup.query("UPDATE invitations SET created_at = now() - interval '20 days', expires_at = now() - interval '6 days' WHERE id = $1", [old.invitation.id]);
  await setup.query('ALTER TABLE invitations ENABLE TRIGGER invitations_keep_record');
  assert.equal((await claim('user_dad', old.code)).body.reason, 'expired');
  assert.equal((await disp('GET', '/v1/invitations')).body.invitations.find(i => i.id === old.invitation.id).status, 'expired');

  // The school changed this student's phones after inviting: the old code no longer works.
  const stale = await make({ role: 'guardian', studentId: 'stu1', phone: DAD });
  await setup.query(`DELETE FROM guardian_contacts WHERE student_id = 'stu1' AND phone = '${DAD}'`);
  assert.equal((await claim('user_dad', stale.code)).body.reason, 'cancelled');
  assert.equal(await actingAs('user_dad', 's1', 'guardian'), undefined);

  // One code submitted twice at once (two people, or a double tap): exactly one wins.
  const race = await make({ role: 'guardian', studentId: 'stu1', phone: MUM });
  const racers = ['user_a', 'user_b', 'user_c', 'user_d', 'user_e', 'user_f', 'user_g', 'user_h'];
  // Straight to the store, so the claims really overlap in the database (no token signing between).
  const store = invitationStore(pool, KEY);
  // Open the connections first: otherwise the one warm connection finishes before the rest connect.
  await Promise.all(racers.map(() => pool.query('SELECT pg_sleep(0.05)')));
  const settled = await Promise.allSettled(racers.map(subject => store.claim({ issuer: ISSUER, subject }, normalizeCode(race.code))));
  const results = settled.map(r => ({ status: r.status === 'fulfilled' ? 200 : r.reason.status ?? String(r.reason) }));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 410, 410, 410, 410, 410, 410, 410]);
  const { rows: [{ n: linked }] } = await setup.query("SELECT count(*)::int AS n FROM guardian_links WHERE student_id = 'stu1'");
  assert.equal(linked, 1, 'exactly one person got the student');
  // A brand-new login claiming two codes at once ends up as one user.
  const c1 = await make({ role: 'guardian', studentId: 'stu2', phone: MUM });
  const c2 = await make({ role: 'crew', name: 'Suresh' });
  await Promise.all([claim('user_new', c1.code), claim('user_new', c2.code)]);
  const { rows: ids } = await setup.query("SELECT user_id FROM identities WHERE subject = 'user_new'");
  assert.equal(ids.length, 1);
  assert.equal((await actingAs('user_new', 's1', 'guardian'))?.userId, ids[0].user_id);
  assert.equal((await actingAs('user_new', 's1', 'crew'))?.userId, ids[0].user_id);

  // A crew invite sets the name the school office will see.
  const { rows: [crew] } = await setup.query("SELECT display_name FROM school_members WHERE user_id = $1 AND role = 'crew'", [ids[0].user_id]);
  assert.equal(crew.display_name, 'Suresh');

  // A login the school detached cannot be revived with a new invite.
  const winner = racers[results.findIndex(r => r.status === 200)];
  await setup.query('UPDATE identities SET disabled_at = now() WHERE subject = $1', [winner]);
  const again = await make({ role: 'guardian', studentId: 'stu2', phone: MUM });
  const refused = await claim(winner, again.code);
  assert.deepEqual([refused.status, refused.body.reason], [403, 'loginDisabled']);
  assert.equal((await disp('GET', '/v1/invitations')).body.invitations.find(i => i.id === again.invitation.id).status, 'pending', 'the code is not used up');

  // Removed, then re-invited by the school for one child: access comes back for that child only.
  const extra = await make({ role: 'guardian', studentId: 'stu1', phone: MUM });
  assert.equal((await claim('user_new', extra.code)).status, 200);
  const links = async () => (await setup.query('SELECT student_id FROM guardian_links WHERE guardian_id = $1 ORDER BY student_id', [ids[0].user_id])).rows.map(r => r.student_id);
  assert.deepEqual(await links(), ['stu1', 'stu2']);
  const back = await make({ role: 'guardian', studentId: 'stu2', phone: MUM });
  await setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:test', revoke_reason = 'test' WHERE user_id = $1 AND role = 'guardian'", [ids[0].user_id]);
  assert.equal(await actingAs('user_new', 's1', 'guardian'), undefined);
  assert.equal((await claim('user_new', back.code)).status, 200);
  assert.equal((await actingAs('user_new', 's1', 'guardian'))?.role, 'guardian');
  assert.deepEqual(await links(), ['stu2'], 'not the child from before the removal');

  // The API role cannot add or restore school office staff, even directly.
  await assert.rejects(pool.query("INSERT INTO school_members (school_id, user_id, role) VALUES ('s1', 'sneaky', 'dispatcher')"), /operator/);
  await setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:test', revoke_reason = 'test' WHERE user_id = 'disp'");
  await assert.rejects(pool.query("UPDATE school_members SET revoked_at = NULL WHERE user_id = 'disp'"), /operator/);
  await setup.query("UPDATE school_members SET revoked_at = NULL WHERE user_id = 'disp'");
  // Nor re-enable a detached login, nor drop an active guardian's links.
  await assert.rejects(pool.query('UPDATE identities SET disabled_at = NULL WHERE subject = $1', [winner]), /operator/);
  await assert.rejects(pool.query('DELETE FROM guardian_links WHERE guardian_id = $1', [ids[0].user_id]), /operator/);

  // One brand-new person, two parent codes at once: no error, one membership, both children.
  const twin1 = await make({ role: 'guardian', studentId: 'stu1', phone: MUM });
  const twin2 = await make({ role: 'guardian', studentId: 'stu2', phone: MUM });
  await Promise.all(racers.map(() => pool.query('SELECT pg_sleep(0.05)')));
  const pair = await Promise.allSettled([twin1, twin2].map(x => store.claim({ issuer: ISSUER, subject: 'user_twin' }, normalizeCode(x.code))));
  assert.deepEqual(pair.map(r => r.status), ['fulfilled', 'fulfilled'], String(pair.find(r => r.reason)?.reason));
  const { rows: twinLinks } = await setup.query("SELECT l.student_id FROM guardian_links l JOIN identities i ON i.user_id = l.guardian_id WHERE i.subject = 'user_twin' ORDER BY 1");
  assert.deepEqual(twinLinks.map(r => r.student_id), ['stu1', 'stu2']);

  // Codes made by a dispatcher who is then removed stop working.
  await setup.query("INSERT INTO school_members (school_id, user_id, role) VALUES ('s1', 'temp', 'dispatcher')");
  const byTemp = (await as('temp', 's1', 'dispatcher')('POST', '/v1/invitations', { role: 'crew', name: 'Mahesh' })).body;
  await setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:test', revoke_reason = 'test' WHERE user_id = 'temp'");
  assert.equal((await claim('user_mahesh', byTemp.code)).body.reason, 'cancelled');
  assert.equal((await disp('GET', '/v1/invitations')).body.invitations.find(i => i.id === byTemp.invitation.id).status, 'revoked', 'the office sees it as cancelled too');
});

test('invitations: bulk invites every roster phone without a live invite, once', async t => {
  const { disp, as, claim } = await setupAll(t);
  // One already used, one pending: neither is invited again.
  const used = (await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu1', phone: MUM })).body;
  assert.equal((await claim('user_mum', used.code)).status, 200);
  await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu2', phone: MUM });
  assert.equal((await as('crewx', 's1', 'crew')('POST', '/v1/invitations/bulk', {})).status, 403);
  assert.equal((await disp('POST', '/v1/invitations/bulk', { studentIds: 'stu1' })).status, 400);

  const first = await disp('POST', '/v1/invitations/bulk', {});
  assert.equal(first.status, 201);
  assert.deepEqual(first.body.invites.map(i => [i.invitation.studentId, i.invitation.rosterNumber, i.invitation.phone, i.invitation.status]),
    [['stu1', 'A-1', DAD, 'pending']], 'only the phone with no live invite, and only this school');
  assert.match(first.body.invites[0].code, /^.{4}-.{4}-.{4}$/);
  assert.deepEqual((await disp('POST', '/v1/invitations/bulk', {})).body.invites, [], 'running it again invites nobody twice');
  assert.equal((await claim('user_dad', first.body.invites[0].code)).status, 200, 'bulk codes work');
  assert.deepEqual((await disp('POST', '/v1/invitations/bulk', { studentIds: ['stu2'] })).body.invites, []);

  // The printout was lost: replace the pending ones (stu2's), not used ones.
  const lost = (await disp('GET', '/v1/invitations')).body.invitations.find(i => i.studentId === 'stu2' && i.status === 'pending');
  assert.equal((await disp('POST', '/v1/invitations/bulk', { replacePending: 'yes' })).status, 400);
  const again = await disp('POST', '/v1/invitations/bulk', { replacePending: true });
  assert.deepEqual(again.body.invites.map(i => [i.invitation.studentId, i.invitation.phone]), [['stu2', MUM]]);
  const after = (await disp('GET', '/v1/invitations')).body.invitations;
  assert.equal(after.find(i => i.id === lost.id).status, 'revoked');
  assert.equal((await claim('user_x', again.body.invites[0].code)).status, 200);
});

test('invitations: a login with too many refused codes is held off, whatever the code (#194)', async t => {
  const { setup, disp, claim } = await setupAll(t);
  const good = (await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu1', phone: MUM })).body.code;
  const used = (await disp('POST', '/v1/invitations', { role: 'crew', name: 'Ramesh' })).body.code;
  assert.equal((await claim('user_driver', used)).status, 200);

  // A success does not count; refusals of any kind do (unknown and used codes alike). Five in
  // parallel all count, because each attempt is written down before the code is checked.
  const refused = await Promise.all([1, 2, 3, 4].map(() => claim('user_guess', '0000-0000-0000')));
  assert.deepEqual(refused.map(r => r.status), [404, 404, 404, 404]);
  assert.equal((await claim('user_guess', used)).status, 410);
  const held = await claim('user_guess', good);
  assert.deepEqual([held.status, held.body.reason], [429, 'tooManyTries'], 'even a working code waits: the answer reveals nothing');
  assert.ok(Number(held.retryAfter) > 800 && Number(held.retryAfter) <= 900, 'Retry-After until the oldest refusal is 15 minutes old');
  assert.equal((await claim('user_guess', '0000-0000-0000')).status, 429, 'held attempts do not extend the wait');
  const { rows: [{ n }] } = await setup.query('SELECT count(*)::int AS n FROM invite_claim_failures');
  assert.equal(n, 5, 'only the refused claims are on record, as hashes');
  assert.equal((await setup.query('SELECT 1 FROM invite_claim_failures WHERE login_hash LIKE \'%guess%\'')).rowCount, 0);

  // Another login is not affected; the first is let in again once its oldest refusal ages out.
  assert.equal((await claim('user_other', '0000-0000-0000')).status, 404);
  await setup.query("UPDATE invite_claim_failures SET failed_at = failed_at - interval '16 minutes' WHERE id = (SELECT min(id) FROM invite_claim_failures)");
  const ok = await claim('user_guess', good);
  assert.deepEqual([ok.status, ok.body.studentId], [200, 'stu1']);

  // A burst of parallel guesses from a fresh login: at most five are checked.
  const burst = await Promise.all(Array.from({ length: 12 }, () => claim('user_burst', '0000-0000-0000')));
  // Parallel attempts may see each other's records, so fewer than five can be checked, never more.
  const checked = burst.filter(r => r.status === 404).length;
  assert.ok(checked >= 1 && checked <= 5, 'checked ' + checked);
  assert.equal(burst.filter(r => r.status === 429).length, 12 - checked);
});

test('invitations: with INVITE_REQUIRE_PHONE a parent code needs the invited phone, verified (ADR 0014)', async t => {
  const { disp, claim, actingAs } = await setupAll(t, { requirePhone: true });
  const code = (await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu1', phone: MUM })).body.code;

  const none = await claim('user_mum', code);
  assert.deepEqual([none.status, none.body.reason], [403, 'phoneRequired']);
  const other = await claim('user_mum', code, { phone_number: DAD });
  assert.deepEqual([other.status, other.body.reason], [403, 'phoneMismatch']);
  assert.equal(JSON.stringify(other.body).includes('9876543210'), false, 'the refusal never shows the invited number');
  assert.equal((await claim('user_mum', code, { phone: MUM })).body.reason, 'phoneRequired', 'only the configured claim is read');

  // The claim is matched after normalising, the way the roster import stores phones.
  const ok = await claim('user_mum', code, { phone_number: '+91 98765-43210' });
  assert.deepEqual([ok.status, ok.body.studentId], [200, 'stu1']);
  assert.equal((await actingAs('user_mum', 's1', 'guardian'))?.role, 'guardian');

  // Crew codes do not need a phone.
  const crew = (await disp('POST', '/v1/invitations', { role: 'crew', name: 'Ramesh' })).body.code;
  assert.equal((await claim('user_driver', crew)).status, 200);
});

test('invitations: phone refusals count toward the claim throttle', async t => {
  const { disp, claim } = await setupAll(t, { requirePhone: true });
  const code = (await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu1', phone: MUM })).body.code;
  const refused = [];
  for (let i = 0; i < 5; i++) refused.push((await claim('user_thief', code, { phone_number: DAD })).body.reason);
  assert.deepEqual(refused, Array(5).fill('phoneMismatch'));
  const held = await claim('user_thief', code, { phone_number: MUM });
  assert.deepEqual([held.status, held.body.reason], [429, 'tooManyTries'], 'even the right phone waits once held');
});

test('invitations: with the flag off a parent code works without a phone (dev)', async t => {
  const { disp, claim } = await setupAll(t);
  const code = (await disp('POST', '/v1/invitations', { role: 'guardian', studentId: 'stu1', phone: MUM })).body.code;
  assert.equal((await claim('user_mum', code, { phone_number: DAD })).status, 200);
});
