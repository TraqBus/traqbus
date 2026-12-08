import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import pg from 'pg';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { routeHttp, routeStore } from '../../apps/api/src/routes/routes.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';

// Runs under the production grant file, as the trip-http test does.
async function runtimeSchema(t) {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const schema = 'routes_' + suffix, role = 'routes_rt_' + suffix;
  const admin = new pg.Pool({ connectionString, max: 1 });
  const setup = await admin.connect();
  await setup.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}; CREATE ROLE ${role} NOLOGIN; GRANT ${role} TO CURRENT_USER WITH SET TRUE`);
  const dir = new URL('../../apps/api/migrations/', import.meta.url);
  for (const f of (await readdir(dir)).filter(n => n.endsWith('.sql')).sort()) await setup.query(await readFile(new URL(f, dir), 'utf8'));
  await setup.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const grants = await readFile(new URL('../../apps/api/runtime-grants.sql', import.meta.url), 'utf8');
  await setup.query(grants.replaceAll('traqbus_runtime', role).replaceAll('SCHEMA public', `SCHEMA ${schema}`));
  const pool = new pg.Pool({ connectionString, async onConnect(c) { await c.query(`SET search_path TO ${schema}; SET ROLE ${role}`); } });
  t.after(async () => {
    await pool.end();
    await setup.query(`DROP SCHEMA ${schema} CASCADE; DROP ROLE ${role}`);
    setup.release();
    await admin.end();
  });
  return { setup, pool };
}

test('routes: dispatcher edits, crew reads, guardians cannot; deletions are explicit', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','par','guardian'), ('s2','disp2','dispatcher');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu1','1'), ('s1','stu2','2'), ('s2','other','1')`);
  const handler = routeHttp(routeStore(pool), fixtureAuthenticate(pool), error => { throw error; });
  const call = async (user, school, role, method, path, body) => {
    const res = await handler(new Request('http://x' + path, {
      method, body: body && JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json() };
  };
  const disp = (m, p, b) => call('disp', 's1', 'dispatcher', m, p, b);
  const stops = [
    { id: 'gate', name: 'School gate', lat: 12.97, lng: 77.59 },
    { id: 'park', name: 'Cubbon Park', lat: 12.979, lng: 77.59 },
  ];

  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops })).status, 200);
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops })).status, 200, 'idempotent');
  // Reorder swaps positions inside one transaction (deferred uniqueness).
  const reordered = [stops[1], stops[0]];
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: reordered })).status, 200);
  const crewView = await call('crew', 's1', 'crew', 'GET', '/v1/routes');
  assert.deepEqual(crewView.body.routes, [{ id: 'r1', name: 'Morning A', version: 3, stops: reordered }], 'crew reads, order kept');
  // Optimistic concurrency: a save from a stale copy is refused; from the current one it applies.
  const stale = await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops, version: 2 });
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /changed since/);
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: reordered, version: 3 })).body.route.version, 4);
  assert.equal((await disp('PUT', '/v1/routes/fresh', { name: 'New', stops, version: 0 })).body.route.version, 1, 'version 0 creates');
  assert.equal((await disp('PUT', '/v1/routes/fresh', { name: 'New', stops, version: 0 })).status, 409, 'a second create from scratch conflicts');
  assert.equal((await disp('DELETE', '/v1/routes/fresh')).status, 200);
  assert.equal((await call('par', 's1', 'guardian', 'GET', '/v1/routes')).status, 403, 'guardian cannot list routes');
  assert.equal((await call('crew', 's1', 'crew', 'PUT', '/v1/routes/r2', { name: 'x', stops })).status, 403, 'crew cannot edit');
  assert.deepEqual((await call('disp2', 's2', 'dispatcher', 'GET', '/v1/routes')).body, { routes: [] }, 'other school sees nothing');

  // Validation.
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: '', stops })).status, 400);
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'x', stops: [stops[0], stops[0]] })).status, 400, 'duplicate stop');
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'x', stops: [{ ...stops[0], lat: 91 }] })).status, 400, 'bad latitude');

  // Assignments: students and stops must exist on this route and in this school.
  assert.equal((await disp('PUT', '/v1/routes/r1/assignments', { assignments: [{ studentId: 'stu1', stopId: 'park' }] })).status, 200);
  assert.equal((await disp('PUT', '/v1/routes/r1/assignments', { assignments: [{ studentId: 'other', stopId: 'park' }] })).status, 422, 'other school student');
  assert.equal((await disp('PUT', '/v1/routes/r1/assignments', { assignments: [{ studentId: 'stu2', stopId: 'nowhere' }] })).status, 422, 'stop not on route');
  assert.equal((await disp('PUT', '/v1/routes/r1/assignments', { assignments: [{ studentId: 'stu1', stopId: 'park' }, { studentId: 'stu1', stopId: 'gate' }] })).status, 400, 'one stop per student');
  assert.deepEqual((await disp('GET', '/v1/routes/r1/assignments')).body, { assignments: [{ studentId: 'stu1', stopId: 'park' }] }, 'failed writes left the last good list');
  assert.equal((await disp('PUT', '/v1/routes/nope/assignments', { assignments: [] })).status, 404);
  assert.equal((await call('crew', 's1', 'crew', 'GET', '/v1/routes/r1/assignments')).status, 403, 'crew cannot read the stop roster');

  // One student at a time.
  assert.deepEqual((await disp('PUT', '/v1/routes/r1/assignments/stu2', { stopId: 'gate' })).body, { studentId: 'stu2', stopId: 'gate' });
  assert.equal((await disp('PUT', '/v1/routes/r1/assignments/stu2', { stopId: 'nowhere' })).status, 422);
  assert.equal((await disp('PUT', '/v1/routes/r1/assignments/other', { stopId: 'gate' })).status, 422, 'other school student');
  assert.equal((await disp('DELETE', '/v1/routes/r1/assignments/stu2')).status, 200);
  assert.deepEqual((await disp('GET', '/v1/routes/r1/assignments')).body.assignments, [{ studentId: 'stu1', stopId: 'park' }]);

  // Removing an assigned stop names the students instead of unassigning them.
  const strand = await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: [stops[0]] });
  assert.equal(strand.status, 409);
  assert.deepEqual(strand.body.students, [{ studentId: 'stu1', stopId: 'park' }]);
  assert.equal((await disp('DELETE', '/v1/routes/r1')).status, 409, 'unused route with assignments');
  // ...or the same edit moves them: remove 'park', move its riders to a new stop 'market'.
  const market = { id: 'market', name: 'Market', lat: 12.975, lng: 77.59 };
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: [stops[0], market], reassign: { park: 'gate' } })).status, 200);
  assert.deepEqual((await disp('GET', '/v1/routes/r1/assignments')).body.assignments, [{ studentId: 'stu1', stopId: 'gate' }]);
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: [stops[0]], reassign: { market: 'gone' } })).status, 400, 'target must be kept');
  await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: [stops[0], market], reassign: {} });
  assert.deepEqual((await disp('GET', '/v1/routes')).body.routes[0].stops.map(s => s.id), ['gate', 'market'], 'positions compacted in order');
  await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: reordered });

  // Large bodies: 100 stops with long names fit (trip bodies stay at 16 KB).
  const many = Array.from({ length: 100 }, (_, i) => ({ id: 'st' + i, name: 'Stop number ' + i + ' '.padEnd(100, 'x'), lat: 12.9 + i / 1000, lng: 77.5 }));
  assert.equal((await disp('PUT', '/v1/routes/big', { name: 'Big', stops: many })).status, 200);

  // A trip on the route blocks deletion; publish is idempotent on routeId.
  const trips = postgresTrips(pool);
  const actor = { userId: 'disp', schoolId: 's1', role: 'dispatcher' };
  const tripId = randomUUID();
  const plan = [actor, tripId, 'crew', ['stu1'], '2026-12-10'];
  assert.equal((await trips.publish(...plan, { locationSource: 'phone', vehicleId: null, routeId: 'r1' })).created, true);
  assert.equal((await trips.publish(...plan, { locationSource: 'phone', vehicleId: null, routeId: 'r1' })).created, false, 'replay');
  await assert.rejects(trips.publish(...plan, { locationSource: 'phone', vehicleId: null, routeId: null }), { status: 409 }, 'route mismatch conflicts');
  await assert.rejects(trips.publish(actor, randomUUID(), 'crew', ['stu1'], '2026-12-10', { locationSource: 'phone', vehicleId: null, routeId: 'ghost' }), { status: 422 });
  assert.equal((await disp('PUT', '/v1/routes/r1/assignments', { assignments: [] })).status, 200);
  // A route used by a trip is archived: hidden from lists and new trips, history intact.
  assert.deepEqual(await disp('DELETE', '/v1/routes/r1'), { status: 200, body: { archived: true } });
  assert.deepEqual((await disp('GET', '/v1/routes')).body.routes.map(r => r.id), ['big']);
  await assert.rejects(trips.publish(actor, randomUUID(), 'crew', ['stu1'], '2026-12-11', { locationSource: 'phone', vehicleId: null, routeId: 'r1' }), { status: 422 }, 'archived route');
  assert.equal((await setup.query("SELECT route_id FROM trips WHERE id = $1", [tripId])).rows[0].route_id, 'r1');
  assert.equal((await disp('DELETE', '/v1/routes/r1')).status, 404, 'already archived');
  assert.equal((await disp('GET', '/v1/routes/r1/assignments')).status, 404, 'archived route roster');
  assert.equal((await trips.publish(...plan, { locationSource: 'phone', vehicleId: null, routeId: 'r1' })).created, false, 'replay still succeeds after archive');
  const resurrect = await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: reordered });
  assert.equal(resurrect.status, 409, 'no silent restore');
  assert.match(resurrect.body.error, /archived/);
  assert.equal((await disp('PUT', '/v1/routes/r1', { name: 'Morning A', stops: reordered, restore: true })).status, 200, 'explicit restore');

  // An unused route deletes cleanly.
  await disp('PUT', '/v1/routes/r2', { name: 'Spare', stops });
  assert.deepEqual(await disp('DELETE', '/v1/routes/r2'), { status: 200, body: { deleted: true } });
  assert.equal((await disp('DELETE', '/v1/routes/r2')).status, 404);
});
