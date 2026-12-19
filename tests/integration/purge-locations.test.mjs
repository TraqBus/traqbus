import assert from 'node:assert/strict';
import { test } from 'node:test';
import { purgeLocations, retentionDays } from '../../scripts/purge-locations.mjs';
import { setupSchema } from '../helpers/db.mjs';

const DONE = '11111111-1111-4111-8111-111111111111';     // completed, nothing open
const RUNNING = '22222222-2222-4222-8222-222222222222';  // still active
const PANIC = '33333333-3333-4333-8333-333333333333';    // completed, panic still open
const RESOLVED = '44444444-4444-4444-8444-444444444444'; // completed, panic resolved

test('retention purge: old location goes in batches, open panics and running trips stay (#107)', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  await setup.query(`
    INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','c1','crew'), ('s1','disp','dispatcher');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','v1','RJ14-PB-0001'), ('s1','v2','RJ14-PB-0002');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256) VALUES
      ('d1','s1','v1','other','${'a'.repeat(64)}'), ('d2','s1','v2','other','${'b'.repeat(64)}');
    INSERT INTO trips (school_id, id, service_date, crew_id, status, capture_session, final_sequence) VALUES
      ('s1','${DONE}','2026-01-01','c1','completed', gen_random_uuid(), 10),
      ('s1','${RUNNING}','2026-01-01','c1','active', gen_random_uuid(), NULL),
      ('s1','${PANIC}','2026-01-01','c1','completed', gen_random_uuid(), 10),
      ('s1','${RESOLVED}','2026-01-01','c1','completed', gen_random_uuid(), 10);
    INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at, received_at)
      SELECT 's1', t.id, s, 26.9, 75.8, 0, now() - interval '100 days'
      FROM unnest(ARRAY['${DONE}','${RUNNING}','${PANIC}','${RESOLVED}']::uuid[]) AS t(id), generate_series(1, 5) AS s;
    INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at, received_at)
      SELECT 's1', '${DONE}', s, 26.9, 75.8, 0, now() - interval '10 days' FROM generate_series(6, 8) AS s;
    INSERT INTO vehicle_positions (device_id, school_id, vehicle_id, captured_at, latitude, longitude, received_at)
      SELECT d, 's1', v, s, 26.9, 75.8, now() - interval '100 days' FROM (VALUES ('d1','v1'), ('d2','v2')) AS x(d, v), generate_series(1, 7) AS s;
    INSERT INTO vehicle_positions (device_id, school_id, vehicle_id, captured_at, latitude, longitude)
      VALUES ('d2','s1','v2', 100, 26.9, 75.8);
    INSERT INTO panic_incidents (school_id, id, vehicle_id, device_id, trip_id) VALUES
      ('s1', gen_random_uuid(), 'v1', 'd1', '${PANIC}');
    INSERT INTO panic_incidents (school_id, id, vehicle_id, device_id, trip_id, acknowledged_at, acknowledged_by, resolved_at, resolved_by, resolution) VALUES
      ('s1', gen_random_uuid(), 'v2', 'd2', '${RESOLVED}', now(), 'disp', now(), 'disp', 'test');
    INSERT INTO invite_claim_failures (login_hash, failed_at) VALUES ('${'c'.repeat(64)}', now() - interval '2 days'), ('${'d'.repeat(64)}', now());
    INSERT INTO ingest_budgets (school_id, kind, subject, available_at) VALUES ('s1','trip','old', now() - interval '2 hours'), ('s1','trip','new', now());
  `);

  assert.throws(() => retentionDays('0'), /whole number/);
  assert.throws(() => retentionDays('30 days'), /whole number/);
  assert.throws(() => retentionDays(''), /whole number/);
  assert.equal(retentionDays(undefined), 90, 'default 90 days');
  await assert.rejects(purgeLocations(setup, { days: '-1' }), /whole number/);

  const counts = await purgeLocations(setup, { days: '90', batchSize: 2 });
  assert.deepEqual(counts, { location_fixes: 10, vehicle_positions: 7, trip_alerts: 0, invite_claim_failures: 1, ingest_budgets: 1 });
  const fixes = (await setup.query('SELECT trip_id, count(*)::int AS n FROM location_fixes GROUP BY trip_id ORDER BY trip_id')).rows;
  assert.deepEqual(fixes.map(r => [r.trip_id, r.n]), [[DONE, 3], [RUNNING, 5], [PANIC, 5]],
    'recent fixes stay; a running trip and a trip with an open panic keep theirs; a resolved panic does not hold data');
  const positions = (await setup.query('SELECT vehicle_id, count(*)::int AS n FROM vehicle_positions GROUP BY vehicle_id ORDER BY vehicle_id')).rows;
  assert.deepEqual(positions.map(r => [r.vehicle_id, r.n]), [['v1', 7], ['v2', 1]], 'a bus with an open panic keeps its positions');

  // A shorter window from the environment; a second run finds nothing more.
  const shorter = await purgeLocations(setup, { days: '5', batchSize: 1000 });
  assert.equal(shorter.location_fixes, 3);
  assert.deepEqual(await purgeLocations(setup, { days: '5' }), { location_fixes: 0, vehicle_positions: 0, trip_alerts: 0, invite_claim_failures: 0, ingest_budgets: 0 });
});
