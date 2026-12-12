import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { deviceStore } from '../../apps/api/src/devices/ingest.ts';
import { incidentHttp, incidentStore } from '../../apps/api/src/incidents/incidents.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const IMEI = '861234567890123';
const TRIP = '11111111-1111-4111-8111-111111111111';

test('panic incidents: open, join, buffered, acknowledge, resolve; school-scoped and kept', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','disp3','dispatcher'), ('s1','crew','crew'), ('s1','crew2','crew'), ('s1','mum','guardian'), ('s2','disp2','dispatcher');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','DL01AB1234');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at)
      VALUES ('${IMEI}','s1','bus1','ais140','${'a'.repeat(64)}', now());
    INSERT INTO trips (school_id, id, service_date, crew_id, status, capture_session, location_source, vehicle_id)
      VALUES ('s1','${TRIP}', current_date, 'crew', 'active', gen_random_uuid(), 'device', 'bus1')`);
  const devices = deviceStore(pool);
  const unit = { schoolId: 's1', vehicleId: 'bus1' };
  let clock = Date.now() - 60_000;
  const press = (live = true, at = clock += 1000, latitude = 26.9) =>
    devices.recordEvent(IMEI, unit, { kind: 'emergency', capturedAt: at, live, latitude, longitude: 75.8, fields: ['EPB'] });

  const handler = incidentHttp(incidentStore(pool), fixtureAuthenticate(pool), error => { throw error; });
  const call = async (user, school, role, method, path, body) => {
    const res = await handler(new Request('http://x' + path, {
      method, body: body && JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json() };
  };
  const disp = (m, p, b) => call('disp', 's1', 'dispatcher', m, p, b);
  const list = async () => (await disp('GET', '/v1/incidents')).body;

  // A live press opens an incident tied to the trip on that bus; presses within 10 minutes join it.
  assert.equal(await press(), true);
  const replayAt = clock;
  assert.equal(await press(true, clock += 1000, 26.95), true);
  assert.equal(await press(true, replayAt), false, 'a resent press is stored once and not counted again');
  let { incidents, delayed } = await list();
  assert.equal(incidents.length, 1);
  const [first] = incidents;
  assert.deepEqual([first.vehicleId, first.registration, first.tripId, first.crewId, first.presses, first.latitude, first.acknowledgedAt, first.resolvedAt],
    ['bus1', 'DL01AB1234', TRIP, 'crew', 2, 26.9, null, null]);
  assert.equal(first.lastLatitude, 26.95, 'the opening position is kept; the latest is beside it');
  assert.deepEqual(delayed, []);

  // A buffered press (sent late, after the unit was offline) is shown but opens nothing.
  assert.equal(await press(false), true);
  ({ incidents, delayed } = await list());
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].presses, 2);
  assert.deepEqual(delayed.map(d => [d.vehicleId, d.registration, d.capturedAt]), [['bus1', 'DL01AB1234', clock]]);

  // Only this school's dispatchers.
  // The trip's crew sees nothing until a dispatcher acknowledges (a child may press because of
  // the crew); other crew and parents never do.
  assert.deepEqual((await call('crew', 's1', 'crew', 'GET', '/v1/incidents')).body.incidents, [], 'not before the school office has seen it');
  assert.deepEqual((await call('crew2', 's1', 'crew', 'GET', '/v1/incidents')).body.incidents, []);
  assert.equal((await call('mum', 's1', 'guardian', 'GET', '/v1/incidents')).status, 403);
  assert.equal((await call('crew', 's1', 'crew', 'POST', `/v1/incidents/${first.id}/acknowledge`)).status, 403);
  assert.deepEqual((await call('disp2', 's2', 'dispatcher', 'GET', '/v1/incidents')).body.incidents, []);
  assert.equal((await call('disp2', 's2', 'dispatcher', 'POST', `/v1/incidents/${first.id}/acknowledge`)).status, 404);
  assert.equal((await disp('POST', '/v1/incidents/not-a-uuid/acknowledge')).status, 404);
  assert.equal((await disp('POST', '/v1/incidents/22222222-2222-4222-8222-222222222222/acknowledge')).status, 404);
  assert.equal((await disp('GET', `/v1/incidents/${first.id}/acknowledge`)).status, 405);

  // Acknowledge: the first person and time are kept.
  const ack = await disp('POST', `/v1/incidents/${first.id}/acknowledge`);
  assert.equal(ack.body.incident.acknowledgedBy, 'disp');
  const crewView = await call('crew', 's1', 'crew', 'GET', '/v1/incidents');
  assert.deepEqual(crewView.body.incidents.map(i => [i.id, i.registration, i.tripId, i.presses, i.acknowledgedBy]),
    [[first.id, 'DL01AB1234', TRIP, 2, undefined]], 'acknowledged: the trip crew now see it, without who acknowledged');
  assert.ok(crewView.body.incidents[0].acknowledgedAt);
  assert.deepEqual((await call('crew2', 's1', 'crew', 'GET', '/v1/incidents')).body.incidents, [], 'only that trip\'s crew');
  const again = await call('disp3', 's1', 'dispatcher', 'POST', `/v1/incidents/${first.id}/acknowledge`);
  assert.deepEqual([again.status, again.body.incident.acknowledgedBy, again.body.incident.acknowledgedAt], [200, 'disp', ack.body.incident.acknowledgedAt]);

  // Resolve once, with a reason.
  assert.equal((await disp('POST', `/v1/incidents/${first.id}/resolve`, { resolution: 'oops' })).status, 400);
  assert.equal((await disp('POST', `/v1/incidents/${first.id}/resolve`, { resolution: 'test', note: 'x'.repeat(501) })).status, 400);
  const done = await disp('POST', `/v1/incidents/${first.id}/resolve`, { resolution: 'accidental', note: ' A child pressed it. ' });
  assert.deepEqual([done.body.incident.resolution, done.body.incident.note, done.body.incident.resolvedBy], ['accidental', 'A child pressed it.', 'disp']);
  assert.equal((await disp('POST', `/v1/incidents/${first.id}/resolve`, { resolution: 'genuine' })).status, 409, 'not rewritten');
  assert.deepEqual((await call('crew', 's1', 'crew', 'GET', '/v1/incidents')).body.incidents, [], 'closed: gone from the crew view');

  // A press after resolution is a new incident, even within 10 minutes.
  await press();
  ({ incidents } = await list());
  assert.equal(incidents.length, 2);
  assert.equal(incidents[0].resolvedAt, null, 'open incidents come first');
  const second = incidents[0];

  // A press more than 10 minutes after the last one opens a new incident too.
  // The trigger stamps times itself, so age the row with it off (the owner, in the test only).
  await setup.query(`ALTER TABLE panic_incidents DISABLE TRIGGER panic_incidents_keep_record;
    UPDATE panic_incidents SET last_press_at = now() - interval '11 minutes' WHERE id = '${second.id}';
    ALTER TABLE panic_incidents ENABLE TRIGGER panic_incidents_keep_record`);
  await press();
  ({ incidents } = await list());
  assert.equal(incidents.filter(i => !i.resolvedAt).length, 2);

  // Resolving an unacknowledged incident acknowledges it too.
  const direct = await disp('POST', `/v1/incidents/${second.id}/resolve`, { resolution: 'genuine' });
  assert.equal(direct.body.incident.acknowledgedBy, 'disp');

  // Times are the database's: an attempt to backdate an acknowledgement stores now().
  const fourth = (await list()).incidents.find(i => !i.resolvedAt && !i.acknowledgedAt);
  await pool.query(`UPDATE panic_incidents SET acknowledged_at = now() - interval '1 day', acknowledged_by = 'disp' WHERE id = $1`, [fourth.id]);
  const stamped = (await list()).incidents.find(i => i.id === fourth.id);
  assert.ok(Date.now() - new Date(stamped.acknowledgedAt).getTime() < 60_000, 'not backdated');
  // Only a dispatcher of this school can be recorded as responding.
  await assert.rejects(pool.query(`UPDATE panic_incidents SET resolved_by = 'crew', resolved_at = now(), resolution = 'test' WHERE id = $1`, [fourth.id]), /foreign key/);

  // The record is kept: no deletes, no edits after resolution, by anyone.
  await assert.rejects(pool.query('DELETE FROM panic_incidents'), /permission denied/);
  await assert.rejects(setup.query('DELETE FROM panic_incidents'), /panic incidents are kept/);
  await assert.rejects(setup.query(`UPDATE panic_incidents SET note = 'edited' WHERE id = $1`, [first.id]), /resolved panic incident is not changed/);
  const third = (await list()).incidents.find(i => !i.resolvedAt);
  await disp('POST', `/v1/incidents/${third.id}/acknowledge`);
  await assert.rejects(setup.query(`UPDATE panic_incidents SET acknowledged_by = 'someone' WHERE id = $1`, [third.id]), /acknowledgement is not changed/);
  await press();
  assert.equal((await list()).incidents.find(i => i.id === third.id).presses, 2, 'an acknowledged open incident still counts presses');
});

test('panic incidents: a press on a bus with no running trip still opens one', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','DL01AB1234');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at)
      VALUES ('${IMEI}','s1','bus1','ais140','${'a'.repeat(64)}', now())`);
  assert.equal(await deviceStore(pool).recordEvent(IMEI, { schoolId: 's1', vehicleId: 'bus1' },
    { kind: 'emergency', capturedAt: null, live: true, latitude: null, longitude: null, fields: ['EPB'] }), true, 'no fix, no trip: still an alarm');
  const { incidents } = await incidentStore(pool).list({ userId: 'disp', schoolId: 's1', role: 'dispatcher' });
  assert.deepEqual(incidents.map(i => [i.tripId, i.crewId, i.latitude, i.presses]), [[null, null, null, 1]]);
  // Health packets never open incidents.
  await deviceStore(pool).recordEvent(IMEI, { schoolId: 's1', vehicleId: 'bus1' },
    { kind: 'health', capturedAt: null, live: true, latitude: null, longitude: null, fields: ['HLM'] });
  assert.equal((await incidentStore(pool).list({ userId: 'disp', schoolId: 's1', role: 'dispatcher' })).incidents.length, 1);
});

test('panic incidents: two presses at the same moment open one incident', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','DL01AB1234');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at) VALUES
      ('${IMEI}','s1','bus1','ais140','${'a'.repeat(64)}', now()), ('861234567890999','s1','bus1','ais140','${'b'.repeat(64)}', now())`);
  const devices = deviceStore(pool);
  const at = Date.now();
  const ev = n => ({ kind: 'emergency', capturedAt: at + n, live: true, latitude: 26.9, longitude: 75.8, fields: ['EPB'] });
  // Two units on one bus (or a unit and its reconnect), many presses at once.
  await Promise.all(Array.from({ length: 8 }, (_, n) => devices.recordEvent(n % 2 ? '861234567890999' : IMEI, { schoolId: 's1', vehicleId: 'bus1' }, ev(n))));
  const { rows } = await setup.query('SELECT presses FROM panic_incidents');
  assert.deepEqual(rows, [{ presses: 8 }]);
});
