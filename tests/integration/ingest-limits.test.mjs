import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { fleetHttp, fleetStore } from '../../apps/api/src/devices/fleet.ts';
import { deviceIngestHttp, deviceStore } from '../../apps/api/src/devices/ingest.ts';
import { BUDGETS, INGEST_BURST, takeIngestSlot } from '../../apps/api/src/ingest-limits.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const TRIP = '44444444-4444-4444-8444-444444444444';
const hash = value => createHash('sha256').update(value).digest('hex');

// Runs under the production grants: budgets, started_at and the health query all need them.
test('ingest limits: fixes, device positions and guardian polls get a burst, then 429 (#19, #98)', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu1','1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','c1','crew'), ('s1','g1','guardian');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','stu1','g1');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','v1','RJ14-PB-0001');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256) VALUES ('dev1','s1','v1','vendor_feed','${hash('secret-1')}');`);
  const trips = tripHttp(postgresTrips(pool), fixtureAuthenticate(pool), e => { throw e; });
  const devices = deviceIngestHttp(deviceStore(pool), e => { throw e; });
  const fleet = fleetHttp(fleetStore(pool), fixtureAuthenticate(pool), e => { throw e; });
  const send = async (handler, user, role, method, path, body) => {
    const res = await handler(new Request('http://x' + path, {
      method, body: body && JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json(), retryAfter: res.headers.get('retry-after') };
  };
  const push = async positions => {
    const res = await devices(new Request('http://x/v1/devices/dev1/positions', {
      method: 'POST', body: JSON.stringify({ positions }), headers: { authorization: 'Bearer secret-1', 'content-type': 'application/json' },
    }));
    return { status: res.status, retryAfter: res.headers.get('retry-after') };
  };
  const refill = () => setup.query('DELETE FROM ingest_budgets');
  const count = async sql => (await setup.query(sql)).rows[0].n;

  await t.test('a budget lets exactly the burst through, even in parallel', async () => {
    const results = await Promise.all(Array.from({ length: 50 }, () => takeIngestSlot(pool, 's1', 'device', 'parallel')));
    assert.equal(results.filter(Boolean).length, INGEST_BURST);
    // One step later, exactly one more.
    await setup.query("UPDATE ingest_budgets SET available_at = available_at - interval '1 second' WHERE subject = 'parallel'");
    assert.equal(await takeIngestSlot(pool, 's1', 'device', 'parallel'), true);
    assert.equal(await takeIngestSlot(pool, 's1', 'device', 'parallel'), false);
  });

  await t.test('crew fixes: a burst of 120 at 5 per second, then 429 with Retry-After and nothing stored', async () => {
    const published = await send(trips, 'disp', 'dispatcher', 'POST', '/v1/trips',
      { tripId: TRIP, crewId: 'c1', studentIds: ['stu1'], serviceDate: '2026-12-15', vehicleId: 'v1' });
    assert.equal(published.status, 201);
    const started = await send(trips, 'c1', 'crew', 'POST', `/v1/trips/${TRIP}/start`, {});
    assert.equal(started.status, 200);
    const { rows: [trip] } = await setup.query('SELECT started_at > now() - interval \'1 minute\' AS recent FROM trips WHERE id = $1', [TRIP]);
    assert.equal(trip.recent, true, 'start records when the trip went active');
    const fix = sequence => send(trips, 'c1', 'crew', 'POST', `/v1/trips/${TRIP}/fixes`,
      { captureSession: started.body.captureSession, sequence, latitude: 26.9, longitude: 75.8, capturedAt: Date.now() - 1000 });
    // The budget refills at 5 per second while the loop runs, so count until the first refusal.
    let i = 0;
    let limited;
    while (i < 400) { const r = await fix(++i); if (r.status !== 200) { limited = r; break; } }
    assert.ok(i - 1 >= BUDGETS.trip.burst, 'the whole burst gets through');
    assert.deepEqual([limited?.status, limited?.retryAfter], [429, '1']);
    assert.equal(await count('SELECT count(*)::int AS n FROM location_fixes'), i - 1, 'nothing stored for the refused fix');
    await refill();
    assert.equal((await fix(i)).status, 200, 'the client resends the same fix later');
  });

  await t.test('device positions: 30 requests, then 429', async () => {
    await refill();
    for (let i = 0; i < INGEST_BURST; i++) assert.equal((await push([{ capturedAt: Date.now() - 60_000 + i, latitude: 26.9, longitude: 75.8 }])).status, 200);
    const limited = await push([{ capturedAt: Date.now() - 1000, latitude: 26.9, longitude: 75.8 }]);
    assert.deepEqual([limited.status, limited.retryAfter], [429, '1']);
    assert.equal(await count('SELECT count(*)::int AS n FROM vehicle_positions'), INGEST_BURST);
  });

  await t.test('guardian polling: 30 reads, then 429', async () => {
    await refill();
    for (let i = 0; i < INGEST_BURST; i++) assert.equal((await send(trips, 'g1', 'guardian', 'GET', `/v1/trips/${TRIP}/students/stu1`)).status, 200);
    assert.equal((await send(trips, 'g1', 'guardian', 'GET', `/v1/trips/${TRIP}/students/stu1`)).status, 429);
  });

  await t.test('device health: an active unit silent for 10 minutes during a running trip is flagged', async () => {
    const silent = async () => (await send(fleet, 'disp', 'dispatcher', 'GET', '/v1/vehicles')).body.vehicles[0].devices.map(d => [d.id, d.silentOnTrip]);
    await setup.query("UPDATE tracking_devices SET last_seen_at = now() - interval '11 minutes'");
    assert.deepEqual(await silent(), [['dev1', null]], 'the trip started just now: not yet');
    await setup.query("UPDATE trips SET started_at = now() - interval '20 minutes'");
    assert.deepEqual(await silent(), [['dev1', TRIP]]);
    await setup.query("UPDATE tracking_devices SET last_seen_at = now() - interval '2 minutes'");
    assert.deepEqual(await silent(), [['dev1', null]], 'heard from recently');
    await setup.query("UPDATE tracking_devices SET last_seen_at = NULL");
    assert.deepEqual(await silent(), [['dev1', TRIP]], 'never heard from at all');
    await setup.query("UPDATE trips SET status = 'completed', final_sequence = 31");
    assert.deepEqual(await silent(), [['dev1', null]], 'no running trip');
  });
});
