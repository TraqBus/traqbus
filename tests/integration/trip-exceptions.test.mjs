import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { evaluateTrips } from '../../apps/api/src/eta/evaluator.ts';
import { copyFor, dispatchDue } from '../../apps/api/src/notifications/outbox.ts';
import { attendanceStore } from '../../apps/api/src/trips/attendance.ts';
import { EXCEPTIONS_PATH, tripExceptionHttp, tripExceptions } from '../../apps/api/src/trips/exceptions.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function world(t) {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role, revoked_at, revoked_by, revoke_reason) VALUES
      ('s1','disp','dispatcher',NULL,NULL,NULL), ('s1','crew','crew',NULL,NULL,NULL), ('s1','crew2','crew',NULL,NULL,NULL), ('s1','gone','crew',now(),'operator:test','test'),
      ('s1','gA','guardian',NULL,NULL,NULL), ('s1','gB','guardian',NULL,NULL,NULL), ('s2','disp2','dispatcher',NULL,NULL,NULL), ('s2','crewX','crew',NULL,NULL,NULL);
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kidA','1'), ('s1','kidB','2');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','kidA','gA'), ('s1','kidB','gB');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('tok-a','gA','android'), ('tok-b','gB','android');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','RJ14PB0001'), ('s1','bus2','RJ14PB0002'), ('s2','busX','DL01XX0001');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256) VALUES ('dev1','s1','bus1','vendor_feed','${'b'.repeat(64)}')`);
  const auth = fixtureAuthenticate(pool);
  const exceptions = tripExceptionHttp(tripExceptions(pool), auth, error => { throw error; });
  const trips = tripHttp(postgresTrips(pool), auth, error => { throw error; });
  const handler = req => (EXCEPTIONS_PATH.test(new URL(req.url).pathname) ? exceptions(req) : trips(req));
  const call = async (user, role, method, path, body, school = 's1') => {
    const res = await handler(new Request('http://x' + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json() };
  };
  const disp = (method, path, body) => call('disp', 'dispatcher', method, path, body);
  const publish = async (extra = {}) => {
    const tripId = randomUUID();
    const r = await disp('POST', '/v1/trips', { tripId, serviceDate: DAY, crewId: 'crew', studentIds: ['kidA', 'kidB'], ...extra });
    assert.equal(r.status, 201);
    return tripId;
  };
  const outbox = async tripId => (await setup.query(
    'SELECT kind, payload, not_before, fanned_out_at FROM notification_outbox WHERE trip_id = $1 ORDER BY id', [tripId])).rows;
  const events = async tripId => (await setup.query(
    'SELECT kind, actor_id, actor_role, before, after, at FROM trip_exception_events WHERE trip_id = $1 ORDER BY id', [tripId])).rows;
  const sent = [];
  const notifier = { async send(m) { sent.push(...m); return m.map(() => ({ ok: true })); } };
  return { setup, pool, call, disp, publish, outbox, events, sent, dispatch: () => dispatchDue(pool, notifier) };
}

test('cancel: dispatcher only, scheduled only, guardians told once, crew cannot start, audited', async t => {
  const w = await world(t);
  const { call, disp } = w;
  const trip = await w.publish();
  const path = `/v1/trips/${trip}/cancel`;

  assert.equal((await call('crew', 'crew', 'POST', path, { reason: 'x' })).status, 403);
  assert.equal((await call('gA', 'guardian', 'POST', path, { reason: 'x' })).status, 403);
  assert.equal((await call('disp2', 'dispatcher', 'POST', path, { reason: 'Rain' }, 's2')).status, 404, 'other school: not found');
  assert.equal((await disp('POST', path, {})).status, 400);
  assert.equal((await disp('POST', path, { reason: '   ' })).status, 400);
  assert.equal((await disp('POST', path, { reason: 'x'.repeat(201) })).status, 400);
  assert.equal((await disp('GET', path)).status, 405);
  assert.equal((await disp('POST', '/v1/trips/not-a-uuid/cancel', { reason: 'x' })).status, 404);
  assert.equal((await disp('POST', `/v1/trips/${randomUUID()}/cancel`, { reason: 'x' })).status, 404);
  assert.deepEqual(await w.outbox(trip), [], 'refused calls queue nothing');

  const done = await disp('POST', path, { reason: ' School closed for rain ' });
  assert.equal(done.status, 200);
  assert.deepEqual([done.body.status, done.body.reason], ['cancelled', 'School closed for rain']);
  const again = await disp('POST', path, { reason: 'Other reason' });
  assert.deepEqual([again.status, again.body.reason, again.body.cancelledAt], [200, 'School closed for rain', done.body.cancelledAt], 'idempotent; first reason kept');
  assert.deepEqual((await w.outbox(trip)).map(r => r.kind), ['trip_cancelled'], 'one push event');
  const audit = await w.events(trip);
  assert.equal(audit.length, 1);
  assert.deepEqual([audit[0].kind, audit[0].actor_id, audit[0].actor_role, audit[0].before, audit[0].after],
    ['cancelled', 'disp', 'dispatcher', { status: 'scheduled' }, { status: 'cancelled', reason: 'School closed for rain' }]);

  // Crew cannot start or end it, mark on it, report a delay on it; it cannot be reassigned.
  const start = await call('crew', 'crew', 'POST', `/v1/trips/${trip}/start`);
  assert.deepEqual([start.status, start.body.error], [409, 'Trip was cancelled']);
  assert.equal((await call('crew', 'crew', 'POST', `/v1/trips/${trip}/end`, { captureSession: randomUUID(), finalSequence: 0 })).status, 409);
  assert.equal((await call('crew', 'crew', 'POST', `/v1/trips/${trip}/delay`, { minutes: 10 })).status, 409);
  assert.equal((await disp('POST', `/v1/trips/${trip}/reassign`, { crewId: 'crew2' })).status, 409);
  await assert.rejects(attendanceStore(w.pool).mark({ userId: 'crew', schoolId: 's1', role: 'crew' }, trip, 'kidA', 'absent', Date.now() - 1000, randomUUID(), 'manual'), /cancelled/);

  // Discovery and snapshot show it as cancelled; only dispatchers see the reason.
  const board = (await disp('GET', `/v1/trips?serviceDate=${DAY}`)).body.trips;
  assert.deepEqual([board[0].status, board[0].cancelReason, board[0].delay], ['cancelled', 'School closed for rain', null]);
  const crewList = (await call('crew', 'crew', 'GET', `/v1/trips?serviceDate=${DAY}`)).body.trips;
  assert.deepEqual([crewList[0].status, 'cancelReason' in crewList[0]], ['cancelled', false]);
  const parentList = (await call('gA', 'guardian', 'GET', `/v1/trips?serviceDate=${DAY}`)).body.trips;
  assert.deepEqual(parentList, [{ tripId: trip, status: 'cancelled', studentIds: ['kidA'], delay: null,
    studentCount: null, routeName: null, crewName: null, vehicleRegistration: null, plannedStart: null }]);
  const snap = (await call('gA', 'guardian', 'GET', `/v1/trips/${trip}/students/kidA`)).body;
  assert.deepEqual([snap.status, snap.freshness, snap.latest, snap.delay], ['cancelled', 'unavailable', null, null]);

  // Guardians of the trip's students get the push, in their language at send time.
  await w.setup.query("INSERT INTO guardian_alert_preferences (school_id, guardian_id, language) VALUES ('s1','gB','hi')");
  await w.dispatch();
  const pushes = w.sent.filter(m => m.data.kind === 'trip_cancelled');
  assert.deepEqual(pushes.map(m => [m.to, m.title]).sort(), [['tok-a', 'Bus trip cancelled'], ['tok-b', 'बस यात्रा रद्द']]);
  assert.deepEqual(pushes[0].data.studentIds.length, 1);

  // A running or finished trip is not cancelled.
  const running = await w.publish();
  await call('crew', 'crew', 'POST', `/v1/trips/${running}/start`);
  const refused = await disp('POST', `/v1/trips/${running}/cancel`, { reason: 'x' });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /has started/);
  assert.equal((await w.events(running)).length, 0);
});

test('delay: dispatcher or assigned crew, scheduled or active, latest wins, one push per 10 min', async t => {
  const w = await world(t);
  const { call, disp } = w;
  const trip = await w.publish();
  const path = `/v1/trips/${trip}/delay`;

  for (const minutes of [4, 121, 7.5, '10', null]) assert.equal((await disp('POST', path, { minutes })).status, 400, `minutes ${minutes}`);
  assert.equal((await disp('POST', path, { minutes: 10, note: 'x'.repeat(141) })).status, 400);
  assert.equal((await disp('POST', path, { minutes: 10, note: 5 })).status, 400);
  assert.equal((await call('gA', 'guardian', 'POST', path, { minutes: 10 })).status, 403);
  assert.equal((await call('crew2', 'crew', 'POST', path, { minutes: 10 })).status, 404, 'only the trip crew');
  assert.equal((await call('gone', 'crew', 'POST', path, { minutes: 10 })).status, 401, 'revoked crew cannot sign in');
  assert.equal((await call('disp2', 'dispatcher', 'POST', path, { minutes: 10 }, 's2')).status, 404);

  // Scheduled: the crew reports it before starting.
  const first = await call('crew', 'crew', 'POST', path, { minutes: 15, note: ' Flat tyre ' });
  assert.equal(first.status, 200);
  assert.deepEqual([first.body.status, first.body.delay.minutes, first.body.delay.note], ['scheduled', 15, 'Flat tyre']);
  let rows = await w.outbox(trip);
  assert.deepEqual(rows.map(r => [r.kind, r.payload, r.not_before]), [['trip_delayed', { minutes: 15 }, null]]);

  // A new report before the push went out replaces it.
  await call('crew', 'crew', 'POST', `/v1/trips/${trip}/start`);
  await disp('POST', path, { minutes: 20 });
  rows = await w.outbox(trip);
  assert.deepEqual(rows.filter(r => r.kind === 'trip_delayed').map(r => r.payload), [{ minutes: 20 }], 'still one pending delay push');

  // Snapshot and discovery show the delay; parents never see the note.
  const snap = (await call('gA', 'guardian', 'GET', `/v1/trips/${trip}/students/kidA`)).body;
  assert.equal(snap.delay.minutes, 20);
  assert.ok(snap.delay.reportedAt);
  assert.equal('note' in snap.delay, false);
  const parentRow = (await call('gA', 'guardian', 'GET', `/v1/trips?serviceDate=${DAY}`)).body.trips[0];
  assert.deepEqual([parentRow.delay.minutes, 'note' in parentRow.delay], [20, false]);
  const boardRow = (await disp('GET', `/v1/trips?serviceDate=${DAY}`)).body.trips[0];
  assert.deepEqual([boardRow.delay.minutes, boardRow.delay.note], [20, null], 'the latest report replaced the note too');

  await w.dispatch();
  const late = w.sent.filter(m => m.data.kind === 'trip_delayed');
  assert.deepEqual(late.map(m => [m.to, m.title, m.data.minutes]).sort(),
    [['tok-a', 'Bus is running about 20 min late', 20], ['tok-b', 'Bus is running about 20 min late', 20]]);
  assert.equal(late.some(m => 'note' in m.data), false);

  // Within 10 minutes of that push: the next report is held, and a newer one rewrites it.
  await disp('POST', path, { minutes: 25 });
  await call('crew', 'crew', 'POST', path, { minutes: 30 });
  rows = (await w.outbox(trip)).filter(r => r.kind === 'trip_delayed');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1].payload, { minutes: 30 });
  assert.ok(rows[1].not_before > new Date(Date.now() + 9 * 60_000), 'held for about 10 minutes');
  w.sent.length = 0;
  await w.dispatch();
  assert.equal(w.sent.length, 0, 'held push not sent early');
  await w.setup.query("UPDATE notification_outbox SET not_before = now() - interval '1 second' WHERE kind = 'trip_delayed' AND fanned_out_at IS NULL");
  await w.dispatch();
  assert.deepEqual(w.sent.map(m => m.data.minutes), [30, 30]);

  // Every report is audited with before and after.
  const audit = await w.events(trip);
  assert.deepEqual(audit.map(e => [e.kind, e.actor_id, e.before.minutes, e.after.minutes]),
    [['delayed', 'crew', null, 15], ['delayed', 'disp', 15, 20], ['delayed', 'disp', 20, 25], ['delayed', 'crew', 25, 30]]);

  // A pending delay push for a trip that then finishes is dropped.
  await disp('POST', path, { minutes: 35 });
  const { body: s } = await call('crew', 'crew', 'POST', `/v1/trips/${trip}/start`);
  await call('crew', 'crew', 'POST', `/v1/trips/${trip}/end`, { captureSession: s.captureSession, finalSequence: 0 });
  await w.setup.query("UPDATE notification_outbox SET not_before = NULL WHERE kind = 'trip_delayed'");
  w.sent.length = 0;
  await w.dispatch();
  assert.equal(w.sent.filter(m => m.data.kind === 'trip_delayed').length, 0);
  assert.equal((await disp('POST', path, { minutes: 10 })).status, 409, 'completed: refused');
  const after = (await call('gA', 'guardian', 'GET', `/v1/trips/${trip}/students/kidA`)).body;
  assert.equal(after.delay, null, 'a finished trip shows no delay');
});

test('reassign: dispatcher, scheduled only, validated, guardians told, audited', async t => {
  const w = await world(t);
  const { call, disp } = w;
  const trip = await w.publish();
  const path = `/v1/trips/${trip}/reassign`;

  assert.equal((await call('crew', 'crew', 'POST', path, { crewId: 'crew2' })).status, 403);
  assert.equal((await call('gA', 'guardian', 'POST', path, { crewId: 'crew2' })).status, 403);
  assert.equal((await call('disp2', 'dispatcher', 'POST', path, { crewId: 'crewX' }, 's2')).status, 404);
  assert.equal((await disp('POST', path, {})).status, 400);
  assert.equal((await disp('POST', path, { crewId: 'has space' })).status, 400);
  assert.equal((await disp('POST', path, { locationSource: 'satellite' })).status, 400);
  assert.equal((await disp('POST', path, { crewId: 'gone' })).status, 422, 'revoked crew');
  assert.equal((await disp('POST', path, { crewId: 'gA' })).status, 422, 'not a crew member');
  assert.equal((await disp('POST', path, { crewId: 'crewX' })).status, 422, 'crew of another school');
  assert.equal((await disp('POST', path, { vehicleId: 'nope' })).status, 422);
  assert.equal((await disp('POST', path, { vehicleId: 'busX' })).status, 422, 'bus of another school');
  assert.equal((await disp('POST', path, { locationSource: 'device' })).status, 400, 'GPS unit needs a bus');
  const untracked = await disp('POST', path, { vehicleId: 'bus2', locationSource: 'device' });
  assert.deepEqual([untracked.status, untracked.body.error], [422, 'Vehicle has no active GPS unit']);
  assert.deepEqual(await w.events(trip), []);
  assert.deepEqual(await w.outbox(trip), []);

  // Bus change: guardians are told the new registration.
  const bus = await disp('POST', path, { vehicleId: 'bus1', locationSource: 'device' });
  assert.equal(bus.status, 200);
  assert.deepEqual([bus.body.vehicleId, bus.body.registration, bus.body.locationSource, bus.body.changed], ['bus1', 'RJ14PB0001', 'device', true]);
  // Crew change: the new crew can start it, the old crew no longer sees it.
  const crew = await disp('POST', path, { crewId: 'crew2' });
  assert.deepEqual([crew.status, crew.body.crewId, crew.body.vehicleId], [200, 'crew2', 'bus1']);
  const same = await disp('POST', path, { crewId: 'crew2', vehicleId: 'bus1' });
  assert.equal(same.body.changed, false, 'no change: nothing written');

  assert.deepEqual((await w.outbox(trip)).map(r => [r.kind, r.payload]),
    [['trip_changed', { crewChanged: true, registration: 'RJ14PB0001' }]]);
  const audit = await w.events(trip);
  assert.deepEqual(audit.map(e => [e.kind, e.before, e.after]), [
    ['reassigned', { crewId: 'crew', vehicleId: null, locationSource: 'phone' }, { crewId: 'crew', vehicleId: 'bus1', locationSource: 'device', registration: 'RJ14PB0001' }],
    ['reassigned', { crewId: 'crew', vehicleId: 'bus1', locationSource: 'device' }, { crewId: 'crew2', vehicleId: 'bus1', locationSource: 'device', registration: 'RJ14PB0001' }],
  ]);

  await w.dispatch();
  const changed = w.sent.filter(m => m.to === 'tok-a' && m.data.kind === 'trip_changed').map(m => m.title);
  assert.deepEqual(changed, ['Bus changed to RJ14PB0001']);

  assert.equal((await call('crew', 'crew', 'POST', `/v1/trips/${trip}/start`)).status, 404, 'old crew');
  assert.deepEqual((await call('crew', 'crew', 'GET', `/v1/trips?serviceDate=${DAY}`)).body.trips, []);
  assert.equal((await call('crew2', 'crew', 'POST', `/v1/trips/${trip}/start`)).status, 200, 'new crew');

  // Running: refused with a clear reason.
  const running = await disp('POST', path, { crewId: 'crew' });
  assert.equal(running.status, 409);
  assert.match(running.body.error, /running/);
  assert.equal((await w.events(trip)).length, 2);
});

test('audit trail is append-only for the runtime role and the owner', async t => {
  const w = await world(t);
  const trip = await w.publish();
  await w.disp('POST', `/v1/trips/${trip}/delay`, { minutes: 10 });
  await assert.rejects(w.pool.query('UPDATE trip_exception_events SET actor_id = $1', ['crew']), /permission denied/);
  await assert.rejects(w.pool.query('DELETE FROM trip_exception_events'), /permission denied/);
  await assert.rejects(w.setup.query("UPDATE trip_exception_events SET after = '{}'"), /append-only/);
  await assert.rejects(w.setup.query('DELETE FROM trip_exception_events'), /append-only/);
  await assert.rejects(w.setup.query('TRUNCATE trip_exception_events'), /append-only/);
  assert.equal((await w.events(trip)).length, 1);
  // The runtime role cannot set a cancelled status without the cancel fields.
  await assert.rejects(w.pool.query("UPDATE trips SET status = 'cancelled' WHERE id = $1", [trip]), /trips_cancelled_check/);
});

test('copy for exception pushes in English and Hindi', () => {
  assert.deepEqual(copyFor('trip_cancelled', {}), { title: 'Bus trip cancelled', body: 'The school has cancelled this trip. Please call the school office if you need help.' });
  assert.equal(copyFor('trip_delayed', { minutes: 15 }).title, 'Bus is running about 15 min late');
  assert.equal(copyFor('trip_delayed', { minutes: 15 }, 0, 'hi').title, 'बस करीब 15 मिनट देर से चल रही है');
  assert.equal(copyFor('trip_changed', { registration: 'RJ14', crewChanged: true }).body, 'The driver or attendant has changed too.');
  assert.equal(copyFor('trip_changed', { crewChanged: true }, 0, 'hi').title, 'इस यात्रा के लिए नए ड्राइवर या सहायक');
});

// Absence stays a manual crew mark (ADR 0012, ADR 0015): a bus that passes a child's stop and
// finishes the trip never marks the child absent.
test('GPS never marks a child absent', async t => {
  const w = await world(t);
  const LAT = 12.97, LNG = 77.59, KM = 0.009;
  await w.setup.query(`INSERT INTO routes (school_id, id, name) VALUES ('s1','r1','Morning');
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude) VALUES
      ('s1','r1','home',0,'Home',${LAT},${LNG}), ('s1','r1','school',1,'School',${LAT + 2 * KM},${LNG});
    INSERT INTO student_stops (school_id, route_id, student_id, stop_id) VALUES ('s1','r1','kidA','home'), ('s1','r1','kidB','home')`);
  const trip = await w.publish({ routeId: 'r1' });
  const { body: { captureSession } } = await w.call('crew', 'crew', 'POST', `/v1/trips/${trip}/start`);
  const now = Date.now();
  for (const [i, km] of [0, 0.5, 1, 1.5, 2].entries()) {
    const r = await w.call('crew', 'crew', 'POST', `/v1/trips/${trip}/fixes`,
      { captureSession, sequence: i + 1, latitude: LAT + km * KM, longitude: LNG, capturedAt: now - (5 - i) * 1000 });
    assert.equal(r.status, 200);
    await evaluateTrips(w.pool);
  }
  await w.call('crew', 'crew', 'POST', `/v1/trips/${trip}/end`, { captureSession, finalSequence: 5 });
  await w.dispatch();
  const { rows } = await w.setup.query('SELECT count(*)::int AS n FROM attendance_events WHERE trip_id = $1', [trip]);
  assert.equal(rows[0].n, 0, 'no attendance event of any kind was created');
  const snap = (await w.call('gA', 'guardian', 'GET', `/v1/trips/${trip}/students/kidA`)).body;
  assert.equal(snap.attendance, null);
});

test('cancel racing start commits one transition and its notification', async t => {
  const w = await world(t);
  const trip = await w.publish();
  const [cancel, start] = await Promise.all([
    w.disp('POST', `/v1/trips/${trip}/cancel`, { reason: 'School closed' }),
    w.call('crew', 'crew', 'POST', `/v1/trips/${trip}/start`),
  ]);
  assert.deepEqual([cancel.status, start.status].sort(), [200, 409]);
  const cancelled = cancel.status === 200;
  assert.deepEqual((await w.outbox(trip)).map(row => row.kind), [cancelled ? 'trip_cancelled' : 'trip_started']);
  assert.equal((await w.events(trip)).length, cancelled ? 1 : 0);
});

test('delay clears to on time, coalesces its notification, and requires today in India', async t => {
  const w = await world(t);
  const future = await w.publish({ serviceDate: '2099-01-01' });
  assert.equal((await w.disp('POST', `/v1/trips/${future}/delay`, { minutes: 5 })).status, 409);
  const trip = await w.publish();
  const path = `/v1/trips/${trip}/delay`;
  await w.disp('POST', path, { minutes: 10 });
  const clear = await w.call('crew', 'crew', 'POST', path, { minutes: 0 });
  assert.equal(clear.status, 200);
  assert.equal(clear.body.delay, null);
  await w.disp('POST', path, { minutes: 0 });
  assert.deepEqual((await w.events(trip)).map(e => e.after.minutes), [10, null]);
  assert.deepEqual((await w.outbox(trip)).map(e => e.payload), [{ minutes: 0 }]);
  await w.dispatch();
  assert.deepEqual(w.sent.map(m => m.title), ['Bus is back on time', 'Bus is back on time']);
});

test('two running phone trips cannot take the same replacement bus', async t => {
  const w = await world(t);
  const trips = [await w.publish(), await w.publish({ crewId: 'crew2' })];
  const starts = await Promise.all(trips.map((id, i) => w.call(i ? 'crew2' : 'crew', 'crew', 'POST', `/v1/trips/${id}/start`)));
  const swaps = await Promise.all(trips.map(id => w.disp('POST', `/v1/trips/${id}/reassign`, { vehicleId: 'bus1' })));
  assert.deepEqual(swaps.map(r => r.status).sort(), [200, 409]);
  const winner = swaps.findIndex(r => r.status === 200);
  const trip = trips[winner];
  const startedAgain = await w.call(winner ? 'crew2' : 'crew', 'crew', 'POST', `/v1/trips/${trip}/start`);
  assert.equal(startedAgain.body.captureSession, starts[winner].body.captureSession);
  const next = await w.publish({ vehicleId: 'bus1' });
  assert.equal((await w.call('crew', 'crew', 'POST', `/v1/trips/${next}/start`)).status, 409);
  assert.equal((await w.disp('POST', `/v1/trips/${trip}/reassign`, { locationSource: 'device' })).status, 409);
  // A scheduled trip may be planned on a bus that is out on another run; only its start must wait.
  assert.equal((await w.disp('POST', `/v1/trips/${next}/reassign`, { crewId: 'crew2' })).status, 200, 'crew change on a busy bus');
  const later = await w.publish();
  assert.equal((await w.disp('POST', `/v1/trips/${later}/reassign`, { vehicleId: 'bus1' })).status, 200, 'plan an afternoon trip on a bus still out');
});
