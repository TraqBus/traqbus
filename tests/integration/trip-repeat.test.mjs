import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

// Copies go onto today or later (India), so the days are relative to today.
const india = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const TUE = india(Date.now());
const MON = india(Date.now() - 86_400_000);

async function world(t) {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','crew2','crew'), ('s1','gA','guardian'), ('s2','disp2','dispatcher');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kidA','1'), ('s1','kidB','2');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','kidA','gA');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','RJ14PB0001'), ('s1','bus2','RJ14PB0002');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at) VALUES ('dev2','s1','bus2','vendor_feed','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', now());
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r1','North'), ('s1','r2','South')`);
  const trips = tripHttp(postgresTrips(pool), fixtureAuthenticate(pool), error => { throw error; });
  const call = async (user, role, method, path, body, school = 's1') => {
    const res = await trips(new Request('http://x' + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json() };
  };
  const disp = (method, path, body) => call('disp', 'dispatcher', method, path, body);
  const publish = async extra => {
    const tripId = randomUUID();
    const r = await disp('POST', '/v1/trips', { tripId, serviceDate: MON, crewId: 'crew', studentIds: ['kidA'], ...extra });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return tripId;
  };
  return { setup, call, disp, publish };
}

test('planned start: validated, kept on replay, and orders the day', async t => {
  const w = await world(t);
  for (const bad of ['7:30', '24:00', '07:60', 730, '07:30:00']) {
    assert.equal((await w.disp('POST', '/v1/trips', { tripId: randomUUID(), serviceDate: MON, crewId: 'crew', studentIds: ['kidA'], plannedStart: bad })).status, 400, String(bad));
  }
  const pm = await w.publish({ plannedStart: '14:30' });
  const none = await w.publish();
  const am = await w.publish({ plannedStart: '07:05' });
  const replay = { tripId: am, serviceDate: MON, crewId: 'crew', studentIds: ['kidA'] };
  assert.equal((await w.disp('POST', '/v1/trips', { ...replay, plannedStart: '07:05' })).status, 200);
  assert.equal((await w.disp('POST', '/v1/trips', { ...replay, plannedStart: '07:10' })).status, 409, 'a different time is a different plan');
  const list = (await w.disp('GET', '/v1/trips?serviceDate=' + MON)).body.trips;
  assert.deepEqual(list.map(x => [x.tripId, x.plannedStart]), [[am, '07:05'], [pm, '14:30'], [none, null]]);
  const parent = (await w.call('gA', 'guardian', 'GET', '/v1/trips?serviceDate=' + MON)).body.trips;
  assert.equal(parent[0].plannedStart, '07:05', 'parents see the planned time');
});

test('repeat: copies the last day once, skips cancelled, removed crew and archived routes', async t => {
  const w = await world(t);
  assert.deepEqual((await w.disp('POST', '/v1/trips/repeat', { serviceDate: TUE })).body, { fromDate: null, created: 0, existing: 0, skipped: [] });
  const am = await w.publish({ routeId: 'r1', vehicleId: 'bus1', plannedStart: '07:00', studentIds: ['kidA', 'kidB'] });
  const pm = await w.publish({ routeId: 'r1', plannedStart: '14:00' });
  const gone = await w.publish({ crewId: 'crew2' });
  const old = await w.publish({ routeId: 'r2' });
  const cancelled = await w.publish();
  const unplugged = await w.publish({ locationSource: 'device', vehicleId: 'bus2' });
  await w.setup.query("UPDATE tracking_devices SET revoked_at = now() WHERE id = 'dev2'");
  await w.setup.query(`UPDATE trips SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'disp', cancel_reason = 'x' WHERE id = $1`, [cancelled]);
  await w.setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:test', revoke_reason = 'test' WHERE user_id = 'crew2'");
  await w.setup.query("UPDATE routes SET archived_at = now() WHERE id = 'r2'");

  assert.equal((await w.call('crew', 'crew', 'POST', '/v1/trips/repeat', { serviceDate: TUE })).status, 403);
  assert.equal((await w.disp('POST', '/v1/trips/repeat', { serviceDate: 'tuesday' })).status, 400);
  assert.equal((await w.disp('POST', '/v1/trips/repeat', { serviceDate: TUE, fromDate: TUE })).status, 400);
  assert.equal((await w.disp('POST', '/v1/trips/repeat', { serviceDate: MON })).status, 409, 'never onto a past day');
  assert.equal((await w.disp('POST', '/v1/trips/repeat', { serviceDate: TUE, preview: 'yes' })).status, 400);

  // A preview says what would happen and changes nothing.
  const preview = (await w.disp('POST', '/v1/trips/repeat', { serviceDate: TUE, preview: true })).body;
  assert.deepEqual([preview.fromDate, preview.created, preview.existing, preview.skipped.length], [MON, 2, 0, 3]);
  assert.equal((await w.disp('GET', '/v1/trips?serviceDate=' + TUE)).body.trips.length, 0);
  assert.deepEqual((await w.call('disp2', 'dispatcher', 'POST', '/v1/trips/repeat', { serviceDate: TUE }, 's2')).body.created, 0, 'other school copies nothing');

  // Two clerks press at once: each trip is copied once.
  const [a, b] = await Promise.all([1, 2].map(() => w.disp('POST', '/v1/trips/repeat', { serviceDate: TUE })));
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(a.body.created + b.body.created, 2);
  assert.equal(a.body.fromDate, MON);
  const logged = (await w.setup.query(`SELECT event FROM trip_audit_log WHERE kind = 'trip.publish' AND event->>'repeatedFrom' IS NOT NULL`)).rows;
  assert.equal(logged.length, 2, 'the audit log says which trip each copy came from');
  assert.ok(logged.every(r => r.event.publishedBy === 'disp'), 'and who copied it');
  const reasons = Object.fromEntries(a.body.skipped.filter(s => s.reason !== 'alreadyRepeated').map(s => [s.tripId, s.reason]));
  assert.deepEqual(reasons, { [gone]: 'crewUnavailable', [old]: 'routeArchived', [unplugged]: 'noActiveDevice' });

  const again = (await w.disp('POST', '/v1/trips/repeat', { serviceDate: TUE })).body;
  assert.deepEqual([again.created, again.existing], [0, 2]);
  assert.deepEqual(again.skipped.filter(s => s.reason === 'alreadyRepeated').map(s => s.tripId).sort(), [am, pm].sort());

  const tue = (await w.disp('GET', '/v1/trips?serviceDate=' + TUE)).body.trips;
  assert.deepEqual(tue.map(x => [x.plannedStart, x.routeName, x.vehicleId, x.crewId, x.status, x.studentCount]),
    [['07:00', 'North', 'bus1', 'crew', 'scheduled', 2], ['14:00', 'North', null, 'crew', 'scheduled', 1]]);
  assert.ok(!tue.some(x => [am, pm].includes(x.tripId)), 'copies get new ids');
  const parent = (await w.call('gA', 'guardian', 'GET', '/v1/trips?serviceDate=' + TUE)).body.trips;
  assert.equal(parent.length, 2, 'parents see the repeated trips');
});
