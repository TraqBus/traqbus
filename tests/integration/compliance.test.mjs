import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { complianceHttp } from '../../apps/api/src/compliance/http.ts';
import { profileStore } from '../../apps/api/src/compliance/profiles.ts';
import { reportStore } from '../../apps/api/src/compliance/report.ts';
import { fixtureVahan, manualVahan } from '../../apps/api/src/compliance/vahan.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

async function school(t) {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','mum','guardian'), ('s2','disp2','dispatcher');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','DL01AB1234'), ('s1','bus2','DL01AB0001'), ('s2','bus9','HR26X9999')`);
  return { setup, pool };
}

function caller(handler) {
  return async (user, school, role, method, path, body) => {
    const res = await handler(new Request('http://x' + path, {
      method, body: body && JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json() };
  };
}

const fitness = { kind: 'fitness', number: 'FC-1', issueDate: '2026-01-10', expiryDate: '2027-01-09' };

test('compliance profiles: save revisions, list, clear; dispatcher of the school only; kept', async t => {
  const { setup, pool } = await school(t);
  const call = caller(complianceHttp({ profiles: profileStore(pool), report: reportStore(pool), vahan: manualVahan, pool }, fixtureAuthenticate(pool), error => { throw error; }));
  const disp = (m, p, b) => call('disp', 's1', 'dispatcher', m, p, b);

  let list = await disp('GET', '/v1/compliance');
  assert.equal(list.status, 200);
  assert.equal(list.body.speedLimitKmh, 40, 'CBSE default');
  assert.deepEqual(list.body.vehicles.map(v => [v.vehicleId, v.registration, v.documents, v.driver, v.revision]),
    [['bus2', 'DL01AB0001', [], null, null], ['bus1', 'DL01AB1234', [], null, null]]);

  const profile = {
    documents: [{ kind: 'puc', number: ' PUC-9 ', expiryDate: '2027-03-01' }, fitness, { kind: 'cctv', number: '' }],
    driver: { name: 'Ram Singh', licenceNumber: 'DL-0420110012345', licenceExpiry: '2030-05-01', policeVerificationDate: '2026-06-01', medicalDate: '2026-07-01' },
    attendant: { name: 'Sita Devi', policeVerificationDate: '2026-06-02' },
  };
  const saved = await disp('PUT', '/v1/compliance/vehicles/bus1', profile);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.vehicle.documents, [fitness, { kind: 'puc', number: 'PUC-9', issueDate: null, expiryDate: '2027-03-01' }],
    'trimmed, empty rows dropped, in a fixed order');
  assert.equal(saved.body.vehicle.attendant.licenceNumber, null);
  assert.equal(saved.body.vehicle.recordedBy, 'disp');
  const first = saved.body.vehicle.revision;

  // Invalid input is refused with a reason.
  for (const bad of [
    { documents: [{ kind: 'tyres', number: 'x' }] },
    { documents: [fitness, fitness] },
    { documents: [{ kind: 'permit', issueDate: '2026-02-01', expiryDate: '2026-01-01' }] },
    { documents: [{ kind: 'permit', expiryDate: '2026-02-30' }] },
    { documents: [], driver: { licenceNumber: 'x' } },
    { documents: [{ kind: 'permit', number: 'x'.repeat(161) }] },
  ]) {
    const r = await disp('PUT', '/v1/compliance/vehicles/bus1', bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.body.error);
  }

  // Scoped to the school and to dispatchers.
  assert.equal((await call('disp2', 's2', 'dispatcher', 'PUT', '/v1/compliance/vehicles/bus1', profile)).status, 404);
  assert.deepEqual((await call('disp2', 's2', 'dispatcher', 'GET', '/v1/compliance')).body.vehicles.map(v => v.vehicleId), ['bus9']);
  assert.equal((await call('crew', 's1', 'crew', 'GET', '/v1/compliance')).status, 403);
  assert.equal((await call('mum', 's1', 'guardian', 'PUT', '/v1/compliance/vehicles/bus1', profile)).status, 403);
  assert.equal((await call('nobody', 's1', 'dispatcher', 'GET', '/v1/compliance')).status, 401);
  assert.equal((await disp('PUT', '/v1/compliance/vehicles/bad id', profile)).status, 404);
  assert.equal((await disp('POST', '/v1/compliance')).status, 405);

  // Clearing adds an empty revision; the earlier one stays.
  const cleared = await disp('DELETE', '/v1/compliance/vehicles/bus1');
  assert.deepEqual([cleared.body.vehicle.documents, cleared.body.vehicle.driver], [[], null]);
  assert.ok(cleared.body.vehicle.revision > first);
  const { rows } = await setup.query("SELECT count(*)::int AS n FROM vehicle_compliance_versions WHERE vehicle_id = 'bus1'");
  assert.equal(rows[0].n, 2);

  // The runtime role cannot rewrite or delete a revision, and a trigger stops the owner too.
  await assert.rejects(pool.query("UPDATE vehicle_compliance_versions SET documents = '[]'"), /permission denied/);
  await assert.rejects(pool.query('DELETE FROM vehicle_compliance_versions'), /permission denied/);
  await assert.rejects(setup.query("UPDATE vehicle_compliance_versions SET documents = '[]'"), /revisions are kept/);

  // Speed limit for the report.
  assert.equal((await disp('PUT', '/v1/compliance/settings', { speedLimitKmh: 0 })).status, 400);
  assert.equal((await disp('PUT', '/v1/compliance/settings', { speedLimitKmh: 50 })).status, 200);
  list = await disp('GET', '/v1/compliance');
  assert.equal(list.body.speedLimitKmh, 50);
  assert.equal((await call('disp2', 's2', 'dispatcher', 'GET', '/v1/compliance')).body.speedLimitKmh, 40);
});

test('monthly report: trips, distance, over-speed runs, panic outcomes and documents at month end', async t => {
  const { setup, pool } = await school(t);
  const IMEI = '861234567890123';
  const at = iso => Date.parse(iso);
  await setup.query(`INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at)
      VALUES ('${IMEI}','s1','bus1','ais140','${'a'.repeat(64)}', now());
    INSERT INTO trips (school_id, id, service_date, crew_id, status, capture_session, final_sequence, location_source, vehicle_id) VALUES
      ('s1','11111111-1111-4111-8111-111111111111','2026-11-05','crew','completed',gen_random_uuid(),0,'device','bus1'),
      ('s1','22222222-2222-4222-8222-222222222222','2026-11-06','crew','completed',gen_random_uuid(),3,'phone','bus2'),
      ('s1','44444444-4444-4444-8444-444444444444','2026-12-01','crew','completed',gen_random_uuid(),0,'device','bus1'),
      ('s1','55555555-5555-4555-8555-555555555555','2026-11-30','crew','active',gen_random_uuid(),NULL,'phone',NULL);
    INSERT INTO trips (school_id, id, service_date, crew_id, location_source, vehicle_id) VALUES
      ('s1','33333333-3333-4333-8333-333333333333','2026-11-07','crew','device','bus1')`);
  await setup.query(`UPDATE trips SET started_at = '2026-11-05T02:30:00Z', ended_at = '2026-11-05T03:00:00Z'
      WHERE id = '11111111-1111-4111-8111-111111111111';
    UPDATE trips SET started_at = '2026-11-06T03:00:00Z', ended_at = '2026-11-06T04:00:00Z'
      WHERE id = '22222222-2222-4222-8222-222222222222'`);
  // Tracker on 5 Nov from 08:00 India time: 0.01 degree steps of latitude (1.11 km) a minute apart,
  // one GPS jump, one sustained run over 40, and a final isolated high speed.
  const start = at('2026-11-05T02:30:00Z');
  const track = [[28.60, 30], [28.61, 45], [28.62, 50], [29.50, 50], [28.63, 30], [28.64, 42]];
  for (const [i, [lat, speed]] of track.entries()) {
    const when = lat === 29.50 ? start + i * 60_000 - 59_000 : start + i * 60_000;
    await setup.query(`INSERT INTO vehicle_positions (device_id, school_id, vehicle_id, captured_at, latitude, longitude, speed_kmh, live)
      VALUES ($1,'s1','bus1',$2,$3,77.2,$4,true)`, [IMEI, when, lat, speed]);
  }
  // High readings just outside the trip must affect neither distance nor top speed.
  for (const when of [start - 60_000, start + 30 * 60_000]) {
    await setup.query(`INSERT INTO vehicle_positions (device_id, school_id, vehicle_id, captured_at, latitude, longitude, speed_kmh)
      VALUES ($1,'s1','bus1',$2,28.59,77.2,99)`, [IMEI, when]);
  }
  // Before the month starts in India (31 Oct 18:00 UTC is 23:30 IST): not counted.
  await setup.query(`INSERT INTO vehicle_positions (device_id, school_id, vehicle_id, captured_at, latitude, longitude, speed_kmh, live)
    VALUES ($1,'s1','bus1',$2,10,77.2,90,true)`, [IMEI, at('2026-10-31T18:00:00Z')]);
  for (const [seq, lat] of [[1, 28.70], [2, 28.71], [3, 28.72]]) {
    await setup.query(`INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at)
      VALUES ('s1','22222222-2222-4222-8222-222222222222',$1,$2,77.3,$3)`, [seq, lat, at('2026-11-06T03:00:00Z') + seq * 60_000]);
  }
  await setup.query(`INSERT INTO panic_incidents (school_id, id, vehicle_id, device_id, opened_at, acknowledged_at, acknowledged_by, resolved_at, resolved_by, resolution) VALUES
    ('s1', gen_random_uuid(), 'bus1', '${IMEI}', '2026-11-05T03:00:00Z', '2026-11-05T03:01:00Z', 'disp', '2026-11-05T03:05:00Z', 'disp', 'genuine'),
    ('s1', gen_random_uuid(), 'bus1', '${IMEI}', '2026-11-30T18:00:00Z', '2026-11-30T18:01:00Z', 'disp', '2026-11-30T18:40:00Z', 'disp', 'test'),
    ('s1', gen_random_uuid(), 'bus1', '${IMEI}', '2026-10-30T03:00:00Z', NULL, NULL, NULL, NULL, NULL)`);
  const documents = (fitness) => JSON.stringify([
    { kind: 'fitness', number: 'F', issueDate: null, expiryDate: fitness },
    { kind: 'puc', number: 'P', issueDate: null, expiryDate: '2026-12-15' },
    { kind: 'insurance', number: 'I', issueDate: null, expiryDate: '2027-06-30' },
    { kind: 'cctv', number: 'C', issueDate: null, expiryDate: null }]);
  await setup.query(`INSERT INTO vehicle_compliance_versions (school_id, vehicle_id, recorded_by, recorded_at, documents, driver, attendant) VALUES
    ('s1','bus1','disp','2026-11-02T05:00:00Z',$1,'{"name":"Ram","licenceNumber":"L1","licenceExpiry":"2026-11-10"}','{"name":"Sita"}'),
    ('s1','bus1','disp','2026-12-02T05:00:00Z',$2,'{"name":"Ram","licenceNumber":"L1","licenceExpiry":"2031-11-10"}',NULL)`,
    [documents('2026-11-20'), documents('2027-11-20')]);

  const call = caller(complianceHttp({ profiles: profileStore(pool), report: reportStore(pool), vahan: manualVahan, pool }, fixtureAuthenticate(pool), error => { throw error; }));
  const disp = (m, p) => call('disp', 's1', 'dispatcher', m, p);
  for (const bad of ['', '2026-13', '2026-1', 'x']) assert.equal((await disp('GET', '/v1/compliance/report?month=' + bad)).status, 400, bad);
  assert.equal((await call('crew', 's1', 'crew', 'GET', '/v1/compliance/report?month=2026-11')).status, 403);
  assert.equal((await disp('POST', '/v1/compliance/report?month=2026-11')).status, 405);

  const { status, body } = await disp('GET', '/v1/compliance/report?month=2026-11');
  assert.equal(status, 200);
  assert.deepEqual([body.month, body.monthEnd, body.speedLimitKmh, body.tripsWithoutBus], ['2026-11', '2026-11-30', 40, 1]);
  // Rows were written now (December), after this month ended: no chain head yet for November.
  assert.equal(body.auditHead, null);
  assert.equal((await disp('GET', '/v1/compliance/report?month=2099-01')).body.auditHead.hash.length, 64);
  const [bus2, bus1] = body.vehicles;
  assert.deepEqual([bus1.registration, bus1.tripsRun, bus1.overSpeedEvents, bus1.maxSpeedKmh], ['DL01AB1234', 1, 1, 50]);
  // Both segments touching the jump are dropped, so the distance errs low (3 of 4 real segments).
  assert.ok(Math.abs(bus1.distanceKm - 3.3) < 0.1, 'the jump is dropped: ' + bus1.distanceKm);
  assert.deepEqual(bus1.panic, { open: 1, genuine: 1, accidental: 0, test: 0 }, 'resolved after month end counts as open');
  assert.deepEqual([bus1.documents.fitness, bus1.documents.puc, bus1.documents.insurance, bus1.documents.cctv, bus1.documents.permit],
    ['expired', 'expiring', 'valid', 'recorded', 'missing'], 'the revision in force at month end, not the later renewal');
  assert.deepEqual([bus1.driverLicence, bus1.driver, bus1.attendant], ['expired', 'Ram', 'Sita']);
  assert.deepEqual([bus2.registration, bus2.tripsRun, bus2.overSpeedEvents, bus2.driverLicence], ['DL01AB0001', 1, null, 'missing']);
  assert.ok(Math.abs(bus2.distanceKm - 2.2) < 0.1, 'phone fixes: ' + bus2.distanceKm);

  // Changing the setting after month end leaves both the published threshold and count intact.
  await setup.query(`INSERT INTO school_speed_limits (school_id, recorded_at, speed_limit_kmh)
    VALUES ('s1','2026-11-30T18:30:00Z',60)`);
  const previous = (await disp('GET', '/v1/compliance/report?month=2026-11')).body;
  assert.equal(previous.speedLimitKmh, 40);
  assert.deepEqual(previous.vehicles, body.vehicles);
  assert.equal((await disp('GET', '/v1/compliance/report?month=2026-12')).body.speedLimitKmh, 60);
  // Another school sees only its own buses.
  assert.deepEqual((await call('disp2', 's2', 'dispatcher', 'GET', '/v1/compliance/report?month=2026-11')).body.vehicles.map(v => [v.vehicleId, v.tripsRun]), [['bus9', 0]]);
});

test('monthly speeds and distances reset between trips and India days', async t => {
  const { pool, setup } = await school(t);
  const device = '861234567890123';
  await setup.query(`INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at)
      VALUES ($1,'s1','bus1','ais140',$2,now())`, [device, 'a'.repeat(64)]);
  // A 9-second pair, then one reading on each side of midnight, then a 10-second pair.
  const midnight = Date.parse('2026-11-05T18:30:00Z');
  const groups = [[-60, -51], [-10, 1], [20, 30]];
  for (const [index, times] of groups.entries()) {
    const start = midnight + times[0] * 1000;
    const end = midnight + times[1] * 1000 + 1;
    await setup.query(`INSERT INTO trips (school_id, id, service_date, crew_id, vehicle_id, location_source,
      status, capture_session, final_sequence, started_at, ended_at)
      VALUES ('s1',gen_random_uuid(),'2026-11-05','crew','bus1','device','completed',gen_random_uuid(),0,$1,$2)`,
      [new Date(start), new Date(end)]);
    for (const [i, seconds] of times.entries()) {
      await setup.query(`INSERT INTO vehicle_positions (device_id, school_id, vehicle_id, captured_at, latitude, longitude, speed_kmh)
        VALUES ($1,'s1','bus1',$2,$3,77.2,55)`, [device, midnight + seconds * 1000, 28 + index * 0.002 + i * 0.001]);
    }
  }
  const report = await reportStore(pool).monthly({schoolId: 's1', role: 'dispatcher', userId: 'disp'}, '2026-11');
  const bus = report.vehicles.find(v => v.vehicleId === 'bus1');
  assert.equal(bus.overSpeedEvents, 1);
  assert.equal(bus.distanceKm, 0.2);
});

test('over-speed: limit in force at each reading, gaps end a stretch, an unended trip stops at its day end', async t => {
  const { pool, setup } = await school(t);
  const device = '861234567890124';
  await setup.query(`INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at)
      VALUES ($1,'s1','bus1','ais140',$2,now())`, [device, 'a'.repeat(64)]);
  // Noon in India on a November day, as epoch ms.
  const noon = day => Date.parse(`2026-11-${String(day).padStart(2, '0')}T06:30:00Z`);
  const trip = async (day, ended = true) => setup.query(`INSERT INTO trips (school_id, id, service_date, crew_id, vehicle_id, location_source,
      status, capture_session, final_sequence, started_at, ended_at)
      VALUES ('s1',gen_random_uuid(),$1,'crew','bus1','device',$2,gen_random_uuid(),$3,$4,$5)`,
    [`2026-11-${String(day).padStart(2, '0')}`, ended ? 'completed' : 'active', ended ? 0 : null, new Date(noon(day) - 60_000), ended ? new Date(noon(day) + 3_600_000) : null]);
  const read = async (at, kmh, i) => setup.query(`INSERT INTO vehicle_positions (device_id, school_id, vehicle_id, captured_at, latitude, longitude, speed_kmh)
      VALUES ($1,'s1','bus1',$2,$3,77.2,$4)`, [device, at, 28 + i * 0.0001, kmh]);
  let i = 0;
  // 10 Nov, limit 40: 50 km/h for 10 s counts.
  await trip(10);
  for (const s of [0, 5, 10]) await read(noon(10) + s * 1000, 50, i++);
  // The limit becomes 60 on 15 Nov: the same 50 km/h no longer counts.
  await setup.query(`INSERT INTO school_speed_limits (school_id, recorded_at, speed_limit_kmh) VALUES ('s1','2026-11-15T00:00:00Z',60)`);
  await trip(16);
  for (const s of [0, 5, 10]) await read(noon(16) + s * 1000, 50, i++);
  // 70 km/h twice, 3 minutes apart with nothing between: not one stretch.
  await trip(17);
  for (const s of [0, 180]) await read(noon(17) + s * 1000, 70, i++);
  // A trip left running on 20 Nov: next day's readings are not its.
  await trip(20, false);
  for (const s of [0, 5, 10]) await read(noon(21) + s * 1000, 90, i++);
  const report = await reportStore(pool).monthly({ schoolId: 's1', role: 'dispatcher', userId: 'disp' }, '2026-11');
  const bus = report.vehicles.find(v => v.vehicleId === 'bus1');
  assert.deepEqual([bus.overSpeedEvents, bus.maxSpeedKmh], [1, 70]);
});

test('VAHAN lookup: hidden with the manual provider, read-only with a live one', async t => {
  const { setup, pool } = await school(t);
  const auth = fixtureAuthenticate(pool);
  const deps = vahan => ({ profiles: profileStore(pool), report: reportStore(pool), vahan, pool });
  const manual = caller(complianceHttp(deps(manualVahan), auth, error => { throw error; }));
  assert.equal((await manual('disp', 's1', 'dispatcher', 'GET', '/v1/compliance')).body.vahan, false);
  assert.equal((await manual('disp', 's1', 'dispatcher', 'POST', '/v1/compliance/vehicles/bus1/vahan')).status, 501);

  const live = caller(complianceHttp(deps(fixtureVahan), auth, error => { throw error; }));
  assert.equal((await live('disp', 's1', 'dispatcher', 'GET', '/v1/compliance')).body.vahan, true);
  const found = await live('disp', 's1', 'dispatcher', 'POST', '/v1/compliance/vehicles/bus1/vahan');
  assert.deepEqual(found.body.record, { registration: 'DL01AB1234', fitnessExpiry: '2027-11-15', permitExpiry: '2028-11-01',
    insuranceExpiry: '2027-11-28', pucExpiry: '2026-11-10', source: 'fixture' });
  await setup.query("INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus3','DL01AB0000')");
  assert.deepEqual((await live('disp', 's1', 'dispatcher', 'POST', '/v1/compliance/vehicles/bus3/vahan')).body, { record: null });
  assert.equal((await live('disp2', 's2', 'dispatcher', 'POST', '/v1/compliance/vehicles/bus1/vahan')).status, 404);
  assert.equal((await live('crew', 's1', 'crew', 'POST', '/v1/compliance/vehicles/bus1/vahan')).status, 403);
  assert.equal((await live('disp', 's1', 'dispatcher', 'GET', '/v1/compliance/vehicles/bus1/vahan')).status, 405);
  const { rows } = await setup.query('SELECT count(*)::int AS n FROM vehicle_compliance_versions');
  assert.equal(rows[0].n, 0, 'a lookup saves nothing');

  const failing = caller(complianceHttp(deps({ name: 'x', live: true, lookup: async () => { throw new Error('down'); } }), auth, () => {}));
  assert.equal((await failing('disp', 's1', 'dispatcher', 'POST', '/v1/compliance/vehicles/bus1/vahan')).status, 502);
});
