// ADR 0003 acceptance on a real database (#69, #70): two schools, guardians who join through
// invitations, revocation while a guardian is already watching a trip, and GPS that never
// changes attendance. Single-use, expired and resent invitations are covered in
// invitations.test.mjs; this file covers what happens after a claim, across both schools.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { fixtureAuthenticate, oidcAuthenticate, oidcClaimant } from '../../apps/api/src/auth.ts';
import { invitationHttp, invitationStore } from '../../apps/api/src/invitations/invitations.ts';
import { deviceIngestHttp, deviceStore, sha256 } from '../../apps/api/src/devices/ingest.ts';
import { evaluateTrips } from '../../apps/api/src/eta/evaluator.ts';
import { attendanceStore } from '../../apps/api/src/trips/attendance.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const ISSUER = 'https://idp.test';
const KEY = 'test-invite-code-key-0123456789abcdef';
const MUM = '+919876543210';
const DAD = '+919812345678';
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// Two schools that use the same external roster number for different children.
async function twoSchools(t) {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp1','dispatcher'), ('s1','crew1','crew'), ('s2','disp2','dispatcher'), ('s2','crew2','crew');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kidA','R-100'), ('s1','kidB','R-101'), ('s2','kidZ','R-100');
    INSERT INTO guardian_contacts (school_id, student_id, phone) VALUES
      ('s1','kidA','${MUM}'), ('s1','kidA','${DAD}'), ('s1','kidB','${MUM}'), ('s2','kidZ','${MUM}')`);
  const key = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(key.publicKey)), kid: 'k1', alg: 'RS256' }] });
  const config = { issuer: ISSUER, audience: 'traqbus', jwksUri: 'unused' };
  const token = sub => new SignJWT({ sub }).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(ISSUER).setAudience('traqbus').setExpirationTime('5m').sign(key.privateKey);
  const fail = e => { throw e; };
  const invites = invitationHttp(invitationStore(pool, KEY), fixtureAuthenticate(pool), oidcClaimant(pool, config, jwks), fail);
  // Staff use the fixture identity; guardians use a real signed token, as the Parent app does.
  const staffTrips = tripHttp(postgresTrips(pool), fixtureAuthenticate(pool), fail);
  const parentTrips = tripHttp(postgresTrips(pool), oidcAuthenticate(pool, config, jwks), fail);
  const json = async pending => { const res = await pending; return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') }; };
  const req = (path, method, headers, body) => new Request('http://x' + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
  const staff = (user, school, role) => (method, path, body) => {
    const headers = { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role };
    return json(path.startsWith('/v1/invitations') ? invites(req(path, method, headers, body)) : staffTrips(req(path, method, headers, body)));
  };
  const claim = async (sub, code) => json(invites(req('/v1/invitations/claim', 'POST', { authorization: `Bearer ${await token(sub)}` }, { code })));
  // One sign-in per parent, reused across polls like an open app session.
  const parent = async (sub, school, role = 'guardian') => {
    const bearer = `Bearer ${await token(sub)}`;
    return (method, path) => json(parentTrips(req(path, method, { authorization: bearer, 'traqbus-school': school, 'traqbus-role': role })));
  };
  const invite = async (disp, studentId, phone) => {
    const r = await disp('POST', '/v1/invitations', { role: 'guardian', studentId, phone });
    assert.equal(r.status, 201);
    return r.body;
  };
  return { setup, pool, staff, claim, parent, invite, disp1: staff('disp1', 's1', 'dispatcher'), disp2: staff('disp2', 's2', 'dispatcher') };
}

test('onboarding: two guardians of one child see only that child; the other school and roster twins see nothing', async t => {
  const w = await twoSchools(t);
  const { setup, claim, parent, invite, disp1, disp2 } = w;

  // School A invites two guardians for kidA; school B invites a guardian for its own R-100.
  const mum = await invite(disp1, 'kidA', MUM);
  const dad = await invite(disp1, 'kidA', DAD);
  const zed = await invite(disp2, 'kidZ', MUM);
  assert.deepEqual((await claim('user_mum', mum.code)).body, { schoolId: 's1', role: 'guardian', studentId: 'kidA' });
  assert.deepEqual((await claim('user_dad', dad.code)).body, { schoolId: 's1', role: 'guardian', studentId: 'kidA' });
  assert.deepEqual((await claim('user_zed', zed.code)).body, { schoolId: 's2', role: 'guardian', studentId: 'kidZ' });

  // Each claim is on record: which login took it, and when.
  const { rows: claims } = await setup.query(`SELECT i.school_id, i.student_id, i.claimed_at IS NOT NULL AS at, d.subject
    FROM invitations i JOIN identities d ON d.user_id = i.claimed_by ORDER BY d.subject`);
  assert.deepEqual(claims.map(r => [r.subject, r.school_id, r.student_id, r.at]),
    [['user_dad', 's1', 'kidA', true], ['user_mum', 's1', 'kidA', true], ['user_zed', 's2', 'kidZ', true]]);

  // School A publishes a trip carrying both of its children. The publish is in the audit chain.
  const tripId = randomUUID();
  assert.equal((await disp1('POST', '/v1/trips', { tripId, serviceDate: DAY, crewId: 'crew1', studentIds: ['kidA', 'kidB'] })).status, 201);
  const { rows: audit } = await setup.query('SELECT school_id, kind FROM trip_audit_log WHERE trip_id = $1', [tripId]);
  assert.deepEqual(audit, [{ school_id: 's1', kind: 'trip.publish' }]);

  for (const sub of ['user_mum', 'user_dad']) {
    const as = await parent(sub, 's1');
    const listed = await as('GET', `/v1/trips?serviceDate=${DAY}`);
    assert.deepEqual(listed.body.trips.map(x => [x.tripId, x.studentIds]), [[tripId, ['kidA']]], `${sub} sees only kidA on the trip`);
    assert.equal((await as('GET', `/v1/trips/${tripId}/students/kidA`)).status, 200);
    assert.equal((await as('GET', `/v1/trips/${tripId}/students/kidB`)).status, 404, `${sub} cannot read the other child`);
    assert.deepEqual((await as('GET', '/v1/students')).body.students.map(s => s.studentId ?? s.id), ['kidA']);
  }

  // School B's guardian has the same roster number and the same phone as kidA's mother. Neither
  // gives access: signed in to school A they are not a member; in school B there is no such trip.
  assert.equal((await (await parent('user_zed', 's1'))('GET', `/v1/trips?serviceDate=${DAY}`)).status, 401);
  const zedB = await parent('user_zed', 's2');
  assert.deepEqual((await zedB('GET', `/v1/trips?serviceDate=${DAY}`)).body.trips, []);
  assert.equal((await zedB('GET', `/v1/trips/${tripId}/students/kidA`)).status, 404);
  assert.equal((await zedB('GET', `/v1/trips/${tripId}/students/kidZ`)).status, 404);
  // School B's office sees neither the trip nor school A's children.
  assert.deepEqual((await disp2('GET', `/v1/trips?serviceDate=${DAY}`)).body.trips, []);
  assert.deepEqual((await disp2('GET', '/v1/students')).body.students.map(s => s.studentId ?? s.id), ['kidZ']);

  // There is no provider or admin role: a login naming one is not signed in to any school.
  for (const role of ['provider', 'admin', 'operator']) {
    assert.equal((await (await parent('user_mum', 's1', role))('GET', `/v1/trips?serviceDate=${DAY}`)).status, 401, role);
  }

  // Revoking a pending invite records who revoked it.
  const spare = await invite(disp1, 'kidB', MUM);
  assert.equal((await disp1('POST', `/v1/invitations/${spare.invitation.id}/revoke`)).status, 200);
  const { rows: [revoked] } = await setup.query('SELECT revoked_by, revoked_at IS NOT NULL AS at FROM invitations WHERE id = $1', [spare.invitation.id]);
  assert.deepEqual(revoked, { revoked_by: 'disp1', at: true });
});

test('revocation: a guardian already watching a live trip loses it on the next read', async t => {
  const w = await twoSchools(t);
  const { setup, staff, claim, parent, invite, disp1 } = w;
  assert.equal((await claim('user_mum', (await invite(disp1, 'kidA', MUM)).code)).status, 200);
  assert.equal((await claim('user_dad', (await invite(disp1, 'kidA', DAD)).code)).status, 200);
  const tripId = randomUUID();
  await disp1('POST', '/v1/trips', { tripId, serviceDate: DAY, crewId: 'crew1', studentIds: ['kidA'] });
  const crew = staff('crew1', 's1', 'crew');
  const { body: { captureSession } } = await crew('POST', `/v1/trips/${tripId}/start`);
  let seq = 0;
  const fix = () => crew('POST', `/v1/trips/${tripId}/fixes`,
    { captureSession, sequence: ++seq, latitude: 26.9 + seq / 1000, longitude: 75.8, capturedAt: Date.now() - 1000 });

  // Both parents keep polling with tokens minted before any revocation.
  const mum = await parent('user_mum', 's1');
  const dad = await parent('user_dad', 's1');
  const view = `/v1/trips/${tripId}/students/kidA`;
  assert.equal((await fix()).status, 200);
  for (const as of [mum, dad]) {
    const r = await as('GET', view);
    assert.deepEqual([r.status, r.body.freshness, r.cache], [200, 'fresh', 'no-store'], 'never cached between polls');
  }

  // The school removes the mother mid-trip. Her still-valid token gets nothing on the next poll,
  // and the bus keeps moving for the father.
  const { rows: [{ user_id: mumId }] } = await setup.query("SELECT user_id FROM identities WHERE subject = 'user_mum'");
  await setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:test', revoke_reason = 'test' WHERE school_id = 's1' AND user_id = $1 AND role = 'guardian'", [mumId]);
  assert.equal((await fix()).status, 200);
  assert.equal((await mum('GET', view)).status, 401);
  assert.equal((await mum('GET', `/v1/trips?serviceDate=${DAY}`)).status, 401);
  assert.equal((await mum('GET', '/v1/students')).status, 401);
  const still = await dad('GET', view);
  assert.deepEqual([still.status, still.body.latest.sequence], [200, seq], 'the other guardian is unaffected');

  // Removing only the father's link to the child (membership kept) also ends access at once.
  const { rows: [{ user_id: dadId }] } = await setup.query("SELECT user_id FROM identities WHERE subject = 'user_dad'");
  await setup.query("DELETE FROM guardian_links WHERE school_id = 's1' AND guardian_id = $1 AND student_id = 'kidA'", [dadId]);
  assert.equal((await fix()).status, 200);
  assert.equal((await dad('GET', view)).status, 404);
  assert.deepEqual((await dad('GET', `/v1/trips?serviceDate=${DAY}`)).body.trips, []);
  assert.deepEqual((await dad('GET', '/v1/students')).body.students, []);

  // Detaching the login (identities.disabled_at) also stops a token already in hand.
  await setup.query("UPDATE school_members SET revoked_at = NULL WHERE user_id = $1", [mumId]);
  assert.equal((await mum('GET', view)).status, 200, 'restored by an operator');
  await setup.query("UPDATE identities SET disabled_at = now() WHERE subject = 'user_mum'");
  assert.equal((await mum('GET', view)).status, 401);
});

test('GPS is not attendance: phone fixes and device positions never mark boarded, dropped or absent', async t => {
  const w = await twoSchools(t);
  const { setup, pool, staff, disp1 } = w;
  const LAT = 12.97, LNG = 77.59, KM = 0.009;
  await setup.query(`INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','gA','guardian'), ('s1','gB','guardian');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','kidA','gA'), ('s1','kidB','gB');
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r1','Morning');
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude) VALUES
      ('s1','r1','home',0,'Home',${LAT},${LNG}), ('s1','r1','school',1,'School',${LAT + 2 * KM},${LNG});
    INSERT INTO student_stops (school_id, route_id, student_id, stop_id) VALUES ('s1','r1','kidA','home'), ('s1','r1','kidB','home');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','RJ14PB0001');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at)
      VALUES ('dev1','s1','bus1','ais140','${sha256('dev-secret')}', now())`);
  const crew = staff('crew1', 's1', 'crew');
  const marks = attendanceStore(pool);
  const crewActor = { userId: 'crew1', schoolId: 's1', role: 'crew' };
  const devices = deviceIngestHttp(deviceStore(pool), e => { throw e; });
  const path = [0, 0.5, 1, 1.5, 2];
  const pushed = (lat, at) => devices(new Request('http://x/v1/devices/dev1/positions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer dev-secret' },
    body: JSON.stringify({ positions: [{ capturedAt: at, latitude: lat, longitude: LNG }] }) }));

  for (const source of ['phone', 'device']) {
    const tripId = randomUUID();
    const plan = { tripId, serviceDate: DAY, crewId: 'crew1', studentIds: ['kidA', 'kidB'], routeId: 'r1',
      ...(source === 'device' ? { locationSource: 'device', vehicleId: 'bus1' } : {}) };
    assert.equal((await disp1('POST', '/v1/trips', plan)).status, 201, source);
    const { body: { captureSession } } = await crew('POST', `/v1/trips/${tripId}/start`);
    // The crew boards kidA at home by hand. kidB is never marked.
    const boardedAt = Date.now() - 10_000;
    await marks.mark(crewActor, tripId, 'kidA', 'boarded', boardedAt, randomUUID(), 'manual');

    // The bus drives from home to school, past both children's stop, and stops there.
    const now = Date.now();
    for (const [i, km] of path.entries()) {
      const at = now - (path.length - i) * 1000;
      const r = source === 'phone'
        ? await crew('POST', `/v1/trips/${tripId}/fixes`, { captureSession, sequence: i + 1, latitude: LAT + km * KM, longitude: LNG, capturedAt: at })
        : { status: (await pushed(LAT + km * KM, at)).status };
      assert.equal(r.status, 200, `${source} position ${i}`);
      await evaluateTrips(pool);
    }
    const end = source === 'phone' ? { captureSession, finalSequence: path.length } : { captureSession, finalSequence: 0 };
    assert.equal((await crew('POST', `/v1/trips/${tripId}/end`, end)).status, 200, `${source} end`);
    await evaluateTrips(pool);

    const { rows } = await setup.query('SELECT student_id, kind, source FROM attendance_events WHERE trip_id = $1', [tripId]);
    assert.deepEqual(rows, [{ student_id: 'kidA', kind: 'boarded', source: 'manual' }], `${source}: only the crew's own mark exists`);
    const snapA = (await staff('gA', 's1', 'guardian')('GET', `/v1/trips/${tripId}/students/kidA`)).body;
    const snapB = (await staff('gB', 's1', 'guardian')('GET', `/v1/trips/${tripId}/students/kidB`)).body;
    assert.deepEqual(snapA.attendance, { state: 'boarded', at: boardedAt }, `${source}: reaching school is not a drop-off`);
    assert.equal(snapB.attendance, null, `${source}: passing the stop is not absence`);
  }
  // No boarding pushes were queued by GPS either.
  const { rows: pushes } = await setup.query("SELECT kind FROM notification_outbox WHERE kind IN ('student_boarded', 'student_dropped')");
  assert.deepEqual(pushes.map(p => p.kind), ['student_boarded', 'student_boarded'], 'one per manual mark, none from GPS');
});
