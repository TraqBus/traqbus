import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { evaluateTrips } from '../../apps/api/src/eta/evaluator.ts';
import { dispatchDue } from '../../apps/api/src/notifications/outbox.ts';
import { EXCEPTIONS_PATH, tripExceptionHttp, tripExceptions } from '../../apps/api/src/trips/exceptions.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { operationsHttp } from '../../apps/api/src/school/operations.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

// Cancel reasons parents see, the office ending a running trip, and the silent crew phone alert
// (ADR 0015, answers in ADR 0017).
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function world(t) {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','gA','guardian'), ('s1','gB','guardian');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kidA','1'), ('s1','kidB','2');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','kidA','gA'), ('s1','kidB','gB');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('tok-a','gA','android'), ('tok-b','gB','android');
    INSERT INTO guardian_alert_preferences (school_id, guardian_id, language) VALUES ('s1','gB','hi');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','RJ14PB0001'), ('s1','bus2','RJ14PB0002');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at) VALUES ('dev1','s1','bus1','vendor_feed','${'b'.repeat(64)}', now())`);
  const auth = fixtureAuthenticate(pool);
  const exceptions = tripExceptionHttp(tripExceptions(pool), auth, error => { throw error; });
  const trips = tripHttp(postgresTrips(pool), auth, error => { throw error; });
  const call = async (user, role, method, path, body) => {
    const req = new Request('http://x' + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role, 'content-type': 'application/json' },
    });
    const res = await (EXCEPTIONS_PATH.test(new URL(req.url).pathname) ? exceptions(req) : trips(req));
    return { status: res.status, body: await res.json() };
  };
  const disp = (method, path, body) => call('disp', 'dispatcher', method, path, body);
  const crew = (path, body) => call('crew', 'crew', 'POST', path, body);
  const publish = async (extra = {}) => {
    const tripId = randomUUID();
    assert.equal((await disp('POST', '/v1/trips', { tripId, serviceDate: DAY, crewId: 'crew', studentIds: ['kidA', 'kidB'], ...extra })).status, 201);
    return tripId;
  };
  const start = async tripId => (await crew(`/v1/trips/${tripId}/start`)).body.captureSession;
  const fix = (tripId, captureSession, sequence, capturedAt = Date.now()) =>
    crew(`/v1/trips/${tripId}/fixes`, { captureSession, sequence, latitude: 26.9, longitude: 75.8, capturedAt });
  const outbox = async (tripId, kind) => (await setup.query(
    'SELECT dedupe_key, payload FROM notification_outbox WHERE trip_id = $1 AND kind = $2 ORDER BY id', [tripId, kind])).rows;
  const board = async tripId => (await disp('GET', `/v1/trips?serviceDate=${DAY}`)).body.trips.find(r => r.tripId === tripId);
  const sent = [];
  const notifier = { async send(m) { sent.push(...m); return m.map(() => ({ ok: true })); } };
  return { setup, pool, call, disp, crew, publish, start, fix, outbox, board, sent, dispatch: () => dispatchDue(pool, notifier) };
}

test('cancel reason code: validated, stored, shown to parents in their language; no code keeps the general copy', async t => {
  const w = await world(t);
  const trip = await w.publish();
  const path = `/v1/trips/${trip}/cancel`;
  assert.equal((await w.disp('POST', path, { reason: 'Rain', reasonCode: 'flood' })).status, 400);
  assert.equal((await w.disp('POST', path, { reason: 'Rain', reasonCode: 3 })).status, 400);

  const done = await w.disp('POST', path, { reason: 'Heavy rain, roads flooded near Sitapura', reasonCode: 'weather' });
  assert.deepEqual([done.status, done.body.reasonCode], [200, 'weather']);
  const again = await w.disp('POST', path, { reason: 'x', reasonCode: 'other' });
  assert.equal(again.body.reasonCode, 'weather', 'first result kept');
  assert.deepEqual((await w.outbox(trip, 'trip_cancelled')).map(r => r.payload), [{ reasonCode: 'weather' }]);
  const audit = await w.setup.query('SELECT after FROM trip_exception_events WHERE trip_id = $1', [trip]);
  assert.equal(audit.rows[0].after.reasonCode, 'weather');

  const snap = (await w.call('gA', 'guardian', 'GET', `/v1/trips/${trip}/students/kidA`)).body;
  assert.deepEqual([snap.status, snap.cancelReason], ['cancelled', 'weather']);
  assert.ok(!JSON.stringify(snap).includes('Sitapura'), 'free text never reaches parents');
  assert.equal((await w.board(trip)).cancelReasonCode, 'weather');

  await w.dispatch();
  assert.deepEqual(w.sent.map(m => [m.to, m.title, m.body]).sort(), [
    ['tok-a', 'Bus trip cancelled', 'Reason: bad weather. Please call the school office if you need help.'],
    ['tok-b', 'बस यात्रा रद्द', 'कारण: ख़राब मौसम। मदद के लिए स्कूल ऑफ़िस को फ़ोन करें।'],
  ]);

  const plain = await w.publish();
  await w.disp('POST', `/v1/trips/${plain}/cancel`, { reason: 'Rain' });
  assert.equal((await w.call('gA', 'guardian', 'GET', `/v1/trips/${plain}/students/kidA`)).body.cancelReason, null);
  w.sent.length = 0;
  await w.dispatch();
  assert.equal(w.sent.find(m => m.to === 'tok-a').body, 'The school has cancelled this trip. Please call the school office if you need help.');

  // 'other' gives parents no reason line, only the general message.
  const other = await w.publish();
  await w.disp('POST', `/v1/trips/${other}/cancel`, { reason: 'Driver unwell', reasonCode: 'other' });
  assert.equal((await w.call('gA', 'guardian', 'GET', `/v1/trips/${other}/students/kidA`)).body.cancelReason, 'other');
  w.sent.length = 0;
  await w.dispatch();
  assert.equal(w.sent.find(m => m.to === 'tok-a').body, 'The school has cancelled this trip. Please call the school office if you need help.');
});

test('office end: dispatcher only, active only, completes with committed fixes, parents told once, audited', async t => {
  const w = await world(t);
  const trip = await w.publish();
  const path = `/v1/trips/${trip}/office-end`;
  assert.equal((await w.crew(path, { reason: 'x' })).status, 403);
  assert.equal((await w.call('gA', 'guardian', 'POST', path, { reason: 'x' })).status, 403);
  assert.equal((await w.disp('POST', path, {})).status, 400);
  const early = await w.disp('POST', path, { reason: 'Phone died' });
  assert.equal(early.status, 409, 'a scheduled trip is cancelled instead');

  const session = await w.start(trip);
  assert.equal((await w.fix(trip, session, 1)).status, 200);
  assert.equal((await w.fix(trip, session, 2)).status, 200);
  const done = await w.disp('POST', path, { reason: ' Crew phone died ' });
  assert.deepEqual([done.status, done.body.status, done.body.reason, done.body.finalSequence], [200, 'completed', 'Crew phone died', 2]);
  const again = await w.disp('POST', path, { reason: 'Other' });
  assert.deepEqual([again.status, again.body.reason, again.body.endedAt], [200, 'Crew phone died', done.body.endedAt], 'idempotent');

  const audit = (await w.setup.query('SELECT kind, actor_id, before, after FROM trip_exception_events WHERE trip_id = $1', [trip])).rows;
  assert.deepEqual(audit, [{ kind: 'ended', actor_id: 'disp', before: { status: 'active' }, after: { status: 'completed', reason: 'Crew phone died', finalSequence: 2 } }]);
  const chain = (await w.setup.query("SELECT kind FROM trip_audit_log WHERE trip_id = $1 AND kind = 'trip.end'", [trip])).rows;
  assert.equal(chain.length, 1, 'the hash chain records the end');

  // The phone comes back: its end is accepted as is, new fixes are refused, parents hear once.
  const late = await w.crew(`/v1/trips/${trip}/end`, { captureSession: session, finalSequence: 5 });
  assert.deepEqual([late.status, late.body.status], [200, 'completed']);
  assert.equal((await w.fix(trip, session, 3)).status, 409);
  assert.equal((await w.outbox(trip, 'trip_ended')).length, 1);
  await w.dispatch();
  assert.deepEqual(w.sent.filter(m => m.data.kind === 'trip_ended').map(m => m.title).sort(), ['Trip completed', 'यात्रा पूरी हुई']);
  assert.equal((await w.call('gA', 'guardian', 'GET', `/v1/trips/${trip}/students/kidA`)).body.status, 'completed');
  assert.equal((await w.disp('POST', `/v1/trips/${trip}/cancel`, { reason: 'x' })).status, 409);
});

test('silent crew phone: one alert per loss, not for tracker trips, re-arms after fixes resume', async t => {
  const w = await world(t);
  const phone = await w.publish({ vehicleId: 'bus2' });
  const tracked = await w.publish({ vehicleId: 'bus1', locationSource: 'device' });
  const phoneOnTrackedBus = await w.publish();
  const session = await w.start(phone);
  await w.start(tracked);
  await w.fix(phone, session, 1);
  // Phone on a trip without a bus, then given the tracked bus: the tracker covers it.
  await w.start(phoneOnTrackedBus);
  const backdate = () => w.setup.query(
    `UPDATE trips SET started_at = now() - interval '20 minutes' WHERE school_id = 's1';
     UPDATE trips SET last_fix_at = now() - interval '6 minutes' WHERE school_id = 's1' AND last_fix_at IS NOT NULL;
     UPDATE location_fixes SET received_at = now() - interval '6 minutes' WHERE school_id = 's1'`);

  // A trip just started, or a fix within the window, is not silent.
  await evaluateTrips(w.pool);
  assert.equal((await w.outbox(phone, 'trip_signal_lost')).length, 0);
  await backdate();
  await w.setup.query("UPDATE trips SET vehicle_id = 'bus1' WHERE id = $1", [phoneOnTrackedBus]);
  await evaluateTrips(w.pool);
  await evaluateTrips(w.pool);
  assert.equal((await w.outbox(phone, 'trip_signal_lost')).length, 1, 'once per loss');
  assert.equal((await w.outbox(tracked, 'trip_signal_lost')).length, 0, 'device trip');
  assert.equal((await w.outbox(phoneOnTrackedBus, 'trip_signal_lost')).length, 0, 'bus has an active tracker');
  assert.equal((await w.board(phone)).signalLost, true);
  assert.equal((await w.board(tracked)).signalLost, false);
  assert.equal('signalLost' in (await w.call('crew', 'crew', 'GET', `/v1/trips?serviceDate=${DAY}`)).body.trips[0], false, 'office only');

  // Parents keep the last position, marked stale with its age, and get one push each.
  const snap = (await w.call('gA', 'guardian', 'GET', `/v1/trips/${phone}/students/kidA`)).body;
  assert.equal(snap.freshness, 'stale');
  assert.ok(snap.latest.receiveAgeMs >= 6 * 60_000);
  await w.dispatch();
  assert.deepEqual(w.sent.filter(m => m.data.kind === 'trip_signal_lost').map(m => [m.to, m.title]).sort(),
    [['tok-a', 'Bus location not updating'], ['tok-b', 'बस की लोकेशन अपडेट नहीं हो रही']]);

  // An old backlog fix replayed late does not clear the flag; a recently captured one does.
  assert.equal((await w.fix(phone, session, 2, Date.now() - 10 * 60_000)).status, 200);
  assert.equal((await w.board(phone)).signalLost, true, 'late backlog fix');
  await w.fix(phone, session, 3);
  assert.equal((await w.board(phone)).signalLost, false);
  await evaluateTrips(w.pool);
  assert.equal((await w.outbox(phone, 'trip_signal_lost')).length, 1);

  // Flapping: a second loss within 20 minutes flags the office again but sends no second push.
  await backdate();
  await evaluateTrips(w.pool);
  assert.equal((await w.board(phone)).signalLost, true);
  assert.equal((await w.outbox(phone, 'trip_signal_lost')).length, 1, 'one push per 20 minutes');

  // After the cool-down, a new loss after recovery alerts again.
  await w.setup.query("UPDATE notification_outbox SET created_at = now() - interval '21 minutes' WHERE kind = 'trip_signal_lost'");
  await w.fix(phone, session, 4);
  await backdate();
  await evaluateTrips(w.pool);
  const alerts = await w.outbox(phone, 'trip_signal_lost');
  assert.equal(alerts.length, 2, 're-armed after recovery');
  assert.notEqual(alerts[0].dedupe_key, alerts[1].dedupe_key);

  // Ending the trip from the office clears the flag.
  await w.disp('POST', `/v1/trips/${phone}/office-end`, { reason: 'Crew phone died' });
  const row = (await w.setup.query('SELECT signal_lost_at FROM trips WHERE id = $1', [phone])).rows[0];
  assert.equal(row.signal_lost_at, null);
});

test('a position saved in a dead zone is never shown as live, to parents or the office', async t => {
  const w = await world(t);
  const trip = await w.publish(), session = await w.start(trip);
  const seen = async () => {
    const { freshness, latest } = (await w.call('gA', 'guardian', 'GET', `/v1/trips/${trip}/students/kidA`)).body;
    const live = await operationsHttp(w.pool, fixtureAuthenticate(w.pool), error => { throw error; })(new Request('http://x/v1/live', {
      headers: { 'x-test-user': 'disp', 'x-test-school': 's1', 'x-test-role': 'dispatcher' } }));
    return [freshness, Math.round(latest.receiveAgeMs / 60_000), (await live.json()).buses[0].fresh];
  };
  await w.fix(trip, session, 1, Date.now() - 10 * 60_000);
  assert.deepEqual(await seen(), ['stale', 10, false], 'just arrived, but ten minutes old');
  await w.fix(trip, session, 2, Date.now() - 60_000);
  assert.deepEqual(await seen(), ['fresh', 0, true], 'a phone clock one minute slow is still live');
});
