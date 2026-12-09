import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { fleetHttp, fleetStore } from '../../apps/api/src/devices/fleet.ts';
import { deviceStore } from '../../apps/api/src/devices/ingest.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const IMEI = '861234567890123';

test('fleet: dispatchers register vehicles and provision and revoke devices, school-scoped', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s2','disp2','dispatcher')`);
  const handler = fleetHttp(fleetStore(pool), fixtureAuthenticate(pool), error => { throw error; });
  const call = async (user, school, role, method, path, body) => {
    const res = await handler(new Request('http://x' + path, {
      method, body: body && JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') };
  };
  const disp = (m, p, b) => call('disp', 's1', 'dispatcher', m, p, b);

  assert.deepEqual((await disp('PUT', '/v1/vehicles/bus1', { registration: ' dl01ab1234 ' })).body, { vehicle: { id: 'bus1', registration: 'DL01AB1234' } });
  assert.equal((await disp('PUT', '/v1/vehicles/bus1', { registration: 'DL01AB9999' })).status, 200, 'registration can be corrected');
  assert.equal((await disp('PUT', '/v1/vehicles/bus2', { registration: 'DL01AB9999' })).status, 409, 'registration unique per school');
  assert.equal((await disp('PUT', '/v1/vehicles/bus2', { registration: 'x' })).status, 400);
  assert.equal((await call('disp2', 's2', 'dispatcher', 'PUT', '/v1/vehicles/bus1', { registration: 'DL01AB9999' })).status, 200, 'another school may reuse ids and plates');

  // A vendor-feed device gets a one-time secret that authenticates HTTPS ingest.
  const feed = await disp('POST', '/v1/vehicles/bus1/devices', { deviceId: 'ft-77', kind: 'vendor_feed' });
  assert.equal(feed.status, 201);
  assert.equal(feed.cache, 'no-store', 'secret responses are never cached');
  assert.match(feed.body.secret, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(await deviceStore(pool).authenticate('ft-77', feed.body.secret), { schoolId: 's1', vehicleId: 'bus1' });
  const [row] = (await setup.query(`SELECT secret_sha256 FROM tracking_devices WHERE id = 'ft-77'`)).rows;
  assert.equal(row.secret_sha256, createHash('sha256').update(feed.body.secret).digest('hex'), 'only the hash is stored');

  // AIS-140 identifies by IMEI: no secret is returned, and the id must be an IMEI.
  assert.equal((await disp('POST', '/v1/vehicles/bus1/devices', { deviceId: 'abc', kind: 'ais140' })).status, 400);
  const unit = await disp('POST', '/v1/vehicles/bus1/devices', { deviceId: IMEI, kind: 'ais140' });
  assert.equal(unit.status, 201);
  assert.equal(unit.body.secret, undefined);
  assert.equal(await deviceStore(pool).findAis140(IMEI), undefined, 'pending until a Traqbus operator activates it');
  await assert.rejects(pool.query(`UPDATE tracking_devices SET activated_at = now() WHERE id = '${IMEI}'`), /permission denied/, 'the runtime role cannot self-activate');
  await assert.rejects(pool.query("INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at) VALUES ('861234567890555','s1','bus1','ais140','" + 'a'.repeat(64) + "', now())"), /permission denied/, 'nor activate on insert');
  await setup.query(`UPDATE tracking_devices SET activated_at = now() WHERE id = '${IMEI}'`); // the operator step
  assert.ok(await deviceStore(pool).findAis140(IMEI));
  assert.equal((await call('disp2', 's2', 'dispatcher', 'POST', '/v1/vehicles/bus1/devices', { deviceId: IMEI, kind: 'ais140' })).body.error,
    'This device id cannot be added. Contact Traqbus support.', 'ids are global; nothing about the holder is revealed');
  assert.equal((await disp('POST', '/v1/vehicles/nobus/devices', { deviceId: 'x1', kind: 'other' })).status, 404);
  assert.equal((await disp('POST', '/v1/vehicles/bus1/devices', { deviceId: 'x1', kind: 'gps' })).status, 400);

  const list = (await disp('GET', '/v1/vehicles')).body.vehicles;
  assert.deepEqual(list.map(v => [v.id, v.registration, v.devices.map(d => [d.id, d.kind, d.revokedAt, d.lastSeenAt, d.activatedAt !== null])]),
    [['bus1', 'DL01AB9999', [[IMEI, 'ais140', null, null, true], ['ft-77', 'vendor_feed', null, null, true]]]], 'school-scoped list');

  // Revocation: only this school's active device on this vehicle; permanent and visible.
  assert.equal((await call('disp2', 's2', 'dispatcher', 'POST', `/v1/vehicles/bus1/devices/${IMEI}/revoke`)).status, 404, 'cannot revoke another school\'s unit');
  assert.equal((await disp('POST', `/v1/vehicles/bus1/devices/${IMEI}/revoke`)).status, 200);
  assert.equal((await disp('POST', `/v1/vehicles/bus1/devices/${IMEI}/revoke`)).status, 404, 'already revoked');
  assert.equal(await deviceStore(pool).findAis140(IMEI), undefined, 'the gateway stops accepting it');
  const after = (await disp('GET', '/v1/vehicles')).body.vehicles[0].devices;
  assert.deepEqual(after.map(d => [d.id, d.revokedAt !== null]), [['ft-77', false], [IMEI, true]], 'active first, revoked kept for history');

  assert.equal((await call('crew', 's1', 'crew', 'GET', '/v1/vehicles')).status, 403);
  assert.equal((await disp('DELETE', '/v1/vehicles/bus1')).status, 405);
});
