import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import pg from 'pg';
import { createHttpServer } from '../../apps/api/src/http-server.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { fixtureMembers, loadTwoSchoolFixture, seedTwoSchools } from '../../scripts/seed-staging.mjs';

const pick = ({ tripId, status, studentIds }) => ({ tripId, status, studentIds });

test('the trip HTTP contract persists and isolates a two-school trip', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL in .env.test.local or in the process environment');
  let database;
  let host;
  try {
    database = new URL(connectionString);
    host = new pg.Client({ connectionString }).host;
  } catch {
    assert.fail('TRAQBUS_TEST_DATABASE_URL must be a valid PostgreSQL URL');
  }
  assert(['postgres:', 'postgresql:'].includes(database.protocol),
    'TRAQBUS_TEST_DATABASE_URL must use the postgres or postgresql protocol');
  assert(!host.toLowerCase().includes('-pooler.'),
    'Use the direct Neon URL for this same database. The integration test requires session-scoped schema and role setup.');
  const admin = new pg.Pool({ connectionString });
  const suffix = randomUUID().replaceAll('-', '');
  const schema = 'trip_test_' + suffix;
  const role = 'trip_role_' + suffix;
  let setup;
  let pool;
  let server;
  t.after(async () => {
    try {
      try {
        try {
          if (server?.listening) await server[Symbol.asyncDispose]();
        } finally {
          await pool?.end();
        }
      } finally {
        try {
          await setup?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        } finally {
          await setup?.query(`DROP ROLE IF EXISTS ${role}`);
        }
      }
    } finally {
      setup?.release();
      await admin.end();
    }
  });
  setup = await admin.connect();
  await setup.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}; CREATE ROLE ${role} NOLOGIN;
    GRANT ${role} TO CURRENT_USER WITH SET TRUE`);
  const migrationsDir = new URL('../../apps/api/migrations/', import.meta.url);
  for (const file of (await readdir(migrationsDir)).filter(name => name.endsWith('.sql')).sort()) {
    await setup.query(await readFile(new URL(file, migrationsDir), 'utf8'));
  }
  // Same ledger the migrate script creates, then the production grant file verbatim
  // apart from the role and schema names.
  await setup.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const grants = await readFile(new URL('../../apps/api/runtime-grants.sql', import.meta.url), 'utf8');
  await setup.query(grants.replaceAll('traqbus_runtime', role).replaceAll('SCHEMA public', `SCHEMA ${schema}`));

  const fixture = await loadTwoSchoolFixture();
  await seedTwoSchools(setup, fixture);
  await seedTwoSchools(setup, fixture);
  const { rows: [seedCounts] } = await setup.query(`SELECT
    (SELECT count(*)::integer FROM schools) AS schools,
    (SELECT count(*)::integer FROM students) AS students,
    (SELECT count(*)::integer FROM school_members) AS members,
    (SELECT count(*)::integer FROM guardian_links) AS links`);
  assert.deepEqual(seedCounts, { schools: 2, students: 2, members: 9, links: 4 });
  const actors = new Map(fixtureMembers(fixture).map(actor => [actor.schoolId + '/' + actor.userId, actor]));

  pool = new pg.Pool({
    connectionString,
    async onConnect(client) {
      await client.query(`SET search_path TO ${schema}; SET ROLE ${role}`);
    },
  });
  const { rows: [databaseContext] } = await pool.query(
    'SELECT current_user AS role, current_schema() AS schema',
  );
  assert.deepEqual(databaseContext, { role, schema });
  const errors = [];
  const handler = tripHttp(postgresTrips(pool), async request =>
    actors.get(request.headers.get('x-test-school') + '/' + request.headers.get('x-test-user')), error => errors.push(error));
  server = createHttpServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  async function call(user, path, expectedStatus, body, method = 'POST', school = 'school-a') {
    const response = await fetch(origin + '/v1/trips' + path, {
      method,
      headers: user ? { 'x-test-user': user, 'x-test-school': school } : {},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    const code = errors.at(-1)?.code;
    const diagnostic = response.status === 500 && typeof code === 'string' && /^[A-Z0-9_]{3,24}$/.test(code)
      ? ' (database error code: ' + code + ')'
      : '';
    assert.equal(response.status, expectedStatus, method + ' ' + path + ': ' + JSON.stringify(data) + diagnostic);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return data;
  }

  const plan = { tripId: randomUUID(), serviceDate: '2026-11-28', crewId: 'crew-a', studentIds: ['student-a'] };
  await call(null, '', 401, plan);
  await call('guardian-a1', '', 403, plan);
  await call('dispatcher-a', '', 422, { ...plan, studentIds: ['student-b'] });
  assert.equal((await setup.query('SELECT count(*) FROM trips')).rows[0].count, '0');
  const { tripId } = await call('dispatcher-a', '', 201, plan);
  assert.equal((await call('dispatcher-a', '', 200, plan)).tripId, tripId);
  await call('dispatcher-a', '', 409, { ...plan, serviceDate: '2026-11-29' });
  const trip = '/' + tripId;
  // A published but unstarted trip reads scheduled/unavailable with no location.
  assert.deepEqual(await call('guardian-a2', trip + '/students/student-a', 200, undefined, 'GET'),
    { status: 'scheduled', freshness: 'unavailable', latest: null, stop: null, eta: null, attendance: null, delay: null, cancelReason: null });
  await call('crew-b', trip + '/start', 404, undefined, 'POST', 'school-b');
  await call('unassigned-crew-a', trip + '/start', 404);
  const { captureSession } = await call('crew-a', trip + '/start', 200);
  assert.equal((await call('crew-a', trip + '/start', 200)).captureSession, captureSession);

  // Dated discovery: each role finds the active trip for its date, scoped correctly.
  assert.deepEqual((await call('dispatcher-a', '?serviceDate=2026-11-28', 200, undefined, 'GET')).trips.map(pick),
    [{ tripId, status: 'active', studentIds: [] }], 'dispatcher sees the school trip');
  assert.deepEqual((await call('crew-a', '?serviceDate=2026-11-28', 200, undefined, 'GET')).trips.map(pick),
    [{ tripId, status: 'active', studentIds: [] }], 'crew sees its assigned trip');
  assert.deepEqual((await call('guardian-a2', '?serviceDate=2026-11-28', 200, undefined, 'GET')).trips.map(pick),
    [{ tripId, status: 'active', studentIds: ['student-a'] }], 'guardian sees the trip with its linked student');
  assert.deepEqual((await call('unassigned-crew-a', '?serviceDate=2026-11-28', 200, undefined, 'GET')).trips.map(pick),
    [], 'unassigned crew in the same school sees nothing');
  await call('dispatcher-a', '', 400, undefined, 'GET');
  await call('dispatcher-a', '?serviceDate=2026-11-28&serviceDate=2026-11-29', 400, undefined, 'GET');
  assert.deepEqual((await call('crew-b', '?serviceDate=2026-11-28', 200, undefined, 'GET', 'school-b')).trips.map(pick),
    [], 'another school sees nothing on that date');
  assert.deepEqual((await call('dispatcher-a', '?serviceDate=2026-11-29', 200, undefined, 'GET')).trips,
    [], 'no trips on an empty date');
  await call('dispatcher-a', '?serviceDate=not-a-date', 400, undefined, 'GET');

  const base = Date.now() - 5000;
  const fix = { captureSession, sequence: 2, latitude: 26, longitude: 75, capturedAt: base + 2000 };
  await call('crew-a', trip + '/fixes', 400, { ...fix, latitude: 200 });
  await call('crew-a', trip + '/fixes', 409, { ...fix, captureSession: randomUUID() });
  const writes = await Promise.all(Array.from({ length: 4 }, () => call('crew-a', trip + '/fixes', 200, fix)));
  assert.equal(writes.filter(row => row.outcome === 'recorded').length, 1);
  assert.equal(writes.filter(row => row.outcome === 'duplicate').length, 3);
  await call('crew-a', trip + '/fixes', 409, { ...fix, latitude: 27 });
  const end = { captureSession, finalSequence: 2 };
  await call('crew-a', trip + '/end', 409, end);
  await call('crew-a', trip + '/fixes', 200, { ...fix, sequence: 1, capturedAt: base + 1000 });
  assert.equal((await setup.query('SELECT count(*) FROM location_fixes')).rows[0].count, '2');

  const view = trip + '/students/student-a';
  for (const expected of fixture.tripReadExpectations) {
    const snapshot = await call(expected.guardianId, view, expected.allowed ? 200 : 404, undefined, 'GET', expected.allowed ? 'school-a' : 'school-b');
    if (expected.allowed) {
      assert.equal(snapshot.latest.sequence, 2);
      assert.equal(snapshot.freshness, 'fresh');
      assert.ok(Number.isInteger(snapshot.latest.receiveAgeMs) && snapshot.latest.receiveAgeMs >= 0, 'fresh fix carries a non-negative server receive age');
    }
  }
  // A fix the server has not heard in a while reads as stale, computed from received_at.
  await setup.query("UPDATE location_fixes SET received_at = now() - interval '10 minutes'");
  const stale = await call('guardian-a2', view, 200, undefined, 'GET');
  assert.equal(stale.freshness, 'stale');
  assert.ok(stale.latest.receiveAgeMs > 60_000, 'stale age reflects the backdated receive time');
  await call('guardian-a1', view, 404, undefined, 'GET', 'school-b');
  await setup.query("DELETE FROM guardian_links WHERE school_id = 'school-a' AND guardian_id = 'guardian-a1'");
  await call('guardian-a1', view, 404, undefined, 'GET');
  await call('guardian-a2', view, 200, undefined, 'GET');

  await call('crew-a', trip + '/end', 200, end);
  await call('crew-a', trip + '/end', 400, { captureSession });
  await call('crew-a', trip + '/end', 200, end);
  await call('crew-a', trip + '/start', 409);
  await call('crew-a', trip + '/end', 409, { ...end, finalSequence: 3 });
  await call('crew-a', trip + '/fixes', 409, { ...fix, sequence: 3 });
  assert.deepEqual(await call('guardian-a2', view, 200, undefined, 'GET'), { status: 'completed', freshness: 'completed', latest: null, stop: null, eta: null, attendance: null, delay: null, cancelReason: null });
  const next = await call('dispatcher-a', '', 201, { ...plan, tripId: randomUUID() });
  const active = '/' + next.tripId;
  const nextSession = (await call('crew-a', active + '/start', 200)).captureSession;
  // An active trip with no fix yet is unavailable, not stale.
  const pending = await call('guardian-a2', active + '/students/student-a', 200, undefined, 'GET');
  assert.deepEqual(pending, { status: 'active', freshness: 'unavailable', latest: null, stop: null, eta: null, attendance: null, delay: null, cancelReason: null });
  await setup.query("UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:test', revoke_reason = 'test' WHERE school_id = 'school-a' AND user_id = 'crew-a' AND role = 'crew'");
  await call('crew-a', active + '/fixes', 404, { ...fix, captureSession: nextSession });
  await call('crew-a', active + '/end', 404, { captureSession: nextSession, finalSequence: 0 });
  assert.deepEqual((await call('crew-a', '?serviceDate=2026-11-28', 200, undefined, 'GET')).trips, [], 'revoked crew discovers no trips');
  await call('dispatcher-a', '', 422, { ...plan, tripId: randomUUID() });
  await seedTwoSchools(setup, fixture);
  await call('guardian-a1', view, 200, undefined, 'GET');
  await call('crew-a', active + '/end', 404, { captureSession: nextSession, finalSequence: 0 });
  assert.deepEqual(errors, []);
});
