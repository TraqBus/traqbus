import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import pg from 'pg';
import { createHttpServer } from '../../apps/api/src/http-server.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { deviceIngestHttp, deviceStore } from '../../apps/api/src/devices/ingest.ts';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { setupSchema, schemaUrl } from '../helpers/db.mjs';

const T_DEVICE = '11111111-1111-4111-8111-111111111111';
const T_PHONE = '22222222-2222-4222-8222-222222222222';
const T_OLD = '33333333-3333-4333-8333-333333333333';
const hash = value => createHash('sha256').update(value).digest('hex');

test('hardware ingestion: device auth, idempotent batches, source-declared snapshots', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  const date = '2026-12-10';
  await setup.query(`
    INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu1','1');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','c1','crew'), ('s1','g1','guardian');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','stu1','g1');
    INSERT INTO vehicles (school_id, id, registration) VALUES
      ('s1','v1','RJ14-PB-0001'), ('s1','v3','RJ14-PB-0003'), ('s2','v2','DL01-AB-0002');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, revoked_at) VALUES
      ('dev1','s1','v1','ais140','${hash('secret-1')}', NULL),
      ('dev3','s1','v3','vendor_feed','${hash('secret-3')}', NULL),
      ('devoff','s1','v1','ais140','${hash('secret-off')}', now());
    UPDATE tracking_devices SET activated_at = now();
  `);
  const pool = new pg.Pool({ connectionString: schemaUrl(connectionString, schema) });
  t.after(() => pool.end());
  const trips = tripHttp(postgresTrips(pool), fixtureAuthenticate(pool), () => {});
  const devices = deviceIngestHttp(deviceStore(pool), () => {});
  const server = createHttpServer(req => new URL(req.url).pathname.startsWith('/v1/devices/') ? devices(req) : trips(req));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;

  async function push(deviceId, secret, body) {
    const response = await fetch(origin + '/v1/devices/' + deviceId + '/positions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(secret ? { authorization: 'Bearer ' + secret } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  async function call(user, role, path, method = 'GET', body) {
    const response = await fetch(origin + path, {
      method,
      headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  const now = Date.now();
  const at = (offsetMs, lat = 26.9) => ({ capturedAt: now + offsetMs, latitude: lat, longitude: 75.8 });

  await t.test('device authentication fails closed and identically', async () => {
    assert.equal((await push('dev1', null, { positions: [at(0)] })).status, 401, 'no secret');
    assert.equal((await push('dev1', 'wrong', { positions: [at(0)] })).status, 401, 'wrong secret');
    assert.equal((await push('nodev', 'secret-1', { positions: [at(0)] })).status, 401, 'unknown device');
    assert.equal((await push('devoff', 'secret-off', { positions: [at(0)] })).status, 401, 'revoked device');
    assert.deepEqual((await push('nodev', 'x', { positions: [at(0)] })).body, { error: 'Device not recognised' });
  });

  await t.test('batches are validated', async () => {
    assert.equal((await push('dev1', 'secret-1', { positions: [] })).status, 400, 'empty batch');
    assert.equal((await push('dev1', 'secret-1', { positions: [{ ...at(0), latitude: 91 }] })).status, 400, 'bad latitude');
    assert.equal((await push('dev1', 'secret-1', { positions: [{ ...at(0), capturedAt: 1.5 }] })).status, 400, 'non-integer time');
    assert.equal((await push('dev1', 'secret-1', { positions: [at(10 * 60_000)] })).status, 400, 'far-future time');
    const tooMany = Array.from({ length: 101 }, (_, i) => at(-i));
    assert.equal((await push('dev1', 'secret-1', { positions: tooMany })).status, 400, 'over 100 positions');
  });

  await t.test('batches are idempotent on (device, capturedAt)', async () => {
    const batch = { positions: [at(-2000, 26.91), at(-1000, 26.92)] };
    assert.deepEqual(await push('dev1', 'secret-1', batch), { status: 200, body: { accepted: 2, duplicates: 0 } });
    assert.deepEqual(await push('dev1', 'secret-1', batch), { status: 200, body: { accepted: 0, duplicates: 2 } });
  });

  await t.test('publishing a device trip requires a known vehicle', async () => {
    const plan = { tripId: T_DEVICE, crewId: 'c1', studentIds: ['stu1'], serviceDate: date, locationSource: 'device' };
    assert.equal((await call('disp', 'dispatcher', '/v1/trips', 'POST', plan)).status, 400, 'device source needs vehicleId');
    assert.equal((await call('disp', 'dispatcher', '/v1/trips', 'POST', { ...plan, vehicleId: 'v2' })).status, 422, 'other school vehicle');
    assert.equal((await call('disp', 'dispatcher', '/v1/trips', 'POST', { ...plan, vehicleId: 'v1' })).status, 201);
    assert.equal((await call('disp', 'dispatcher', '/v1/trips', 'POST', { ...plan, vehicleId: 'v1' })).status, 200, 'replay');
    assert.equal((await call('disp', 'dispatcher', '/v1/trips', 'POST', { ...plan, vehicleId: 'v1', locationSource: 'phone' })).status, 409, 'source change conflicts');
  });

  await t.test('a device trip reads the newest device position once active', async () => {
    const view = '/v1/trips/' + T_DEVICE + '/students/stu1';
    assert.deepEqual((await call('g1', 'guardian', view)).body, { status: 'scheduled', freshness: 'unavailable', latest: null, stop: null, eta: null, attendance: null, delay: null, cancelReason: null });
    assert.equal((await call('c1', 'crew', '/v1/trips/' + T_DEVICE + '/start', 'POST')).status, 200);
    const { body } = await call('g1', 'guardian', view);
    assert.equal(body.freshness, 'fresh');
    assert.equal(body.latest.source, 'device');
    assert.equal(body.latest.latitude, 26.92, 'newest capturedAt wins');
    assert.equal('sequence' in body.latest, false, 'device positions carry no phone sequence');
  });

  await t.test('a late-uploaded old reading is never shown as fresh', async () => {
    assert.equal((await push('dev3', 'secret-3', { positions: [at(-10 * 60_000)] })).status, 200);
    const plan = { tripId: T_OLD, crewId: 'c1', studentIds: ['stu1'], serviceDate: date, vehicleId: 'v3', locationSource: 'device' };
    assert.equal((await call('disp', 'dispatcher', '/v1/trips', 'POST', plan)).status, 201);
    assert.equal((await call('c1', 'crew', '/v1/trips/' + T_OLD + '/start', 'POST')).status, 200);
    const { body } = await call('g1', 'guardian', '/v1/trips/' + T_OLD + '/students/stu1');
    assert.equal(body.freshness, 'stale');
    assert.ok(body.latest.receiveAgeMs >= 10 * 60_000 - 5_000, 'age reflects capture time, not upload time');
  });

  await t.test('positions from a revoked device are no longer shown', async () => {
    await setup.query("UPDATE tracking_devices SET revoked_at = now() WHERE id = 'dev3'");
    const { body } = await call('g1', 'guardian', '/v1/trips/' + T_OLD + '/students/stu1');
    assert.deepEqual(body, { status: 'active', freshness: 'unavailable', latest: null, stop: null, eta: null, attendance: null, delay: null, cancelReason: null });
  });

  await t.test('a device trip ends with finalSequence 0 (no phone fixes)', async () => {
    const start = await call('c1', 'crew', '/v1/trips/' + T_DEVICE + '/start', 'POST');
    const end = await call('c1', 'crew', '/v1/trips/' + T_DEVICE + '/end', 'POST',
      { captureSession: start.body.captureSession, finalSequence: 0 });
    assert.deepEqual(end, { status: 200, body: { status: 'completed' } });
  });
  await t.test('a phone trip on the same vehicle ignores device positions', async () => {
    const plan = { tripId: T_PHONE, crewId: 'c1', studentIds: ['stu1'], serviceDate: date, vehicleId: 'v1' };
    assert.equal((await call('disp', 'dispatcher', '/v1/trips', 'POST', plan)).status, 201);
    assert.equal((await call('c1', 'crew', '/v1/trips/' + T_PHONE + '/start', 'POST')).status, 200);
    assert.deepEqual((await call('g1', 'guardian', '/v1/trips/' + T_PHONE + '/students/stu1')).body,
      { status: 'active', freshness: 'unavailable', latest: null, stop: null, eta: null, attendance: null, delay: null, cancelReason: null });
  });

});
