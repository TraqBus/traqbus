import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import pg from 'pg';
import { createHttpServer } from '../../apps/api/src/http-server.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

// Coverage gaps from issue #23: real races, pending completion, finalSequence 0,
// gap detection, invalid input breadth and unassigned crew writes.
test('trip HTTP: races, pending completion, gaps and invalid input', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('sa'), ('sb');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('sa','disp','dispatcher'), ('sa','crew','crew'), ('sa','crew2','crew'), ('sa','g','guardian'), ('sb','crewb','crew');
    INSERT INTO students (school_id, id, roster_number) VALUES ('sa','kid','1');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('sa','kid','g')`);
  const roles = { disp: 'dispatcher', crew: 'crew', crew2: 'crew', g: 'guardian', crewb: 'crew' };
  const errors = [];
  const server = createHttpServer(tripHttp(postgresTrips(pool), async request => {
    const userId = request.headers.get('x-test-user');
    return userId ? { userId, schoolId: userId === 'crewb' ? 'sb' : 'sa', role: roles[userId] } : undefined;
  }, error => errors.push(error)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // A separate connection watches lock waits while setup holds a lock open.
  const watcher = new pg.Client({ connectionString: process.env.TRAQBUS_TEST_DATABASE_URL });
  await watcher.connect();
  t.after(async () => {
    await watcher.end();
    await server[Symbol.asyncDispose]();
  });
  const origin = 'http://127.0.0.1:' + server.address().port;

  async function send(user, path, body, method = 'POST') {
    const response = await fetch(origin + '/v1/trips' + path, {
      method, headers: { 'x-test-user': user }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  async function call(user, path, expected, body, method) {
    const { status, data } = await send(user, path, body, method);
    assert.equal(status, expected, (method ?? 'POST') + ' ' + path + ' ' + JSON.stringify(body) + ': ' + JSON.stringify(data));
    return data;
  }
  const count = async table => Number((await setup.query(`SELECT count(*) FROM ${table}`)).rows[0].count);

  // Hold a lock from setup, fire the requests, and release only once all of them
  // are waiting behind it (directly or through each other), so they truly overlap.
  const { rows: [{ pid: holder }] } = await setup.query('SELECT pg_backend_pid() AS pid');
  async function race(lockSql, requests) {
    await setup.query('BEGIN');
    await setup.query(lockSql);
    let pending;
    try {
      pending = requests.map(request => request());
      for (let waited = 0; ; waited += 20) {
        const { rows: [{ n }] } = await watcher.query(`WITH RECURSIVE w(pid) AS (
            SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))
            UNION SELECT a.pid FROM pg_stat_activity a JOIN w ON w.pid = ANY(pg_blocking_pids(a.pid)))
          SELECT count(*)::int AS n FROM w`, [holder]);
        if (n === requests.length) break;
        assert.ok(waited < 10_000, `only ${n} of ${requests.length} requests reached the lock`);
        await sleep(20);
      }
    } finally {
      await setup.query('ROLLBACK');
    }
    return Promise.all(pending);
  }

  // Concurrent publishes of one tripId: the roster insert is held, so every other
  // insert waits on the first uncommitted trip row. One 201, the rest clean replays.
  const plan = { tripId: randomUUID(), serviceDate: '2026-11-28', crewId: 'crew', studentIds: ['kid'] };
  const published = await race('LOCK TABLE trip_students IN EXCLUSIVE MODE',
    Array.from({ length: 4 }, () => () => send('disp', '', plan)));
  assert.deepEqual(published.map(r => r.status).sort(), [200, 200, 200, 201], JSON.stringify(published));
  assert.ok(published.every(r => r.data.tripId === plan.tripId));
  assert.equal(await count('trips'), 1);
  assert.equal(await count('trip_students'), 1);
  // A conflicting concurrent publication of the same id is a 409, never a 500.
  const conflictPlan = { ...plan, tripId: randomUUID() };
  const conflicting = await race('LOCK TABLE trip_students IN EXCLUSIVE MODE', [
    () => send('disp', '', conflictPlan), () => send('disp', '', { ...conflictPlan, serviceDate: '2026-11-29' })]);
  assert.deepEqual(conflicting.map(r => r.status).sort(), [201, 409], JSON.stringify(conflicting));

  // Concurrent identical fixes: the fix insert is held, so the first request holds
  // the trip row lock while the others wait on it. Without that lock they would all
  // reach the insert and collide on the primary key (500).
  const trip = '/' + plan.tripId;
  // Before start there is no capture session, so any fix is refused.
  await call('crew', trip + '/fixes', 409, { captureSession: randomUUID(), sequence: 1, latitude: 26, longitude: 75, capturedAt: 1000 });
  const { captureSession } = await call('crew', trip + '/start', 200);
  const base = Date.now() - 20_000;
  const fix = n => ({ captureSession, sequence: n, latitude: 26, longitude: 75 + n / 1000, capturedAt: base + n * 1000 });
  const writes = await race('LOCK TABLE location_fixes IN EXCLUSIVE MODE',
    Array.from({ length: 4 }, () => () => send('crew', trip + '/fixes', fix(1))));
  assert.deepEqual(writes.map(r => r.status), [200, 200, 200, 200], JSON.stringify(writes));
  assert.deepEqual(writes.map(r => r.data.outcome).sort(), ['duplicate', 'duplicate', 'duplicate', 'recorded']);
  assert.equal(await count('location_fixes'), 1);

  // Unassigned crew in the same school, and crew of another school, cannot write.
  await call('crew2', trip + '/fixes', 404, fix(2));
  await call('crew2', trip + '/end', 404, { captureSession, finalSequence: 1 });
  await call('crewb', trip + '/fixes', 404, fix(2));
  assert.equal(await count('location_fixes'), 1);

  // Invalid input is a 400 and writes nothing.
  for (const bad of [{ sequence: 0 }, { sequence: -1 }, { sequence: 1.5 }, { sequence: '2' }, { capturedAt: -1 },
    { capturedAt: 1.5 }, { latitude: -91 }, { longitude: 181 }, { longitude: -181 }, { longitude: null }]) {
    await call('crew', trip + '/fixes', 400, { ...fix(2), ...bad });
  }
  await call('crew', trip + '/fixes', 400, { ...fix(2), captureSession: 'not-a-uuid' });
  for (const finalSequence of [-1, 1.5, '1', null]) await call('crew', trip + '/end', 400, { captureSession, finalSequence });
  await call('crew', '/not-a-uuid/fixes', 404, fix(2));
  await call('crew', '/not-a-uuid/start', 404);
  for (const bad of [{ tripId: 'not-a-uuid' }, { studentIds: [] }, { studentIds: ['kid', 'kid'] },
    { studentIds: Array.from({ length: 101 }, (_, i) => 'k' + i) }, { studentIds: ['bad id'] },
    { serviceDate: '2026-02-30' }, { serviceDate: '2026-1-01' }, { serviceDate: '28-11-2026' }, { crewId: '' }]) {
    await call('disp', '', 400, { ...plan, tripId: randomUUID(), ...bad });
  }
  assert.equal(await count('location_fixes'), 1);
  assert.equal(await count('trips'), 2);

  // Gap detection: finalSequence must equal both the count and the max of stored fixes.
  await call('crew', trip + '/fixes', 200, fix(3));
  await call('crew', trip + '/end', 409, { captureSession, finalSequence: 2 }); // count 2, max 3
  await call('crew', trip + '/end', 409, { captureSession, finalSequence: 3 }); // max 3, count 2
  // Pending completion (acceptance case 5): after a premature end the trip is still active to guardians.
  const snapshot = await call('g', trip + '/students/kid', 200, undefined, 'GET');
  assert.equal(snapshot.status, 'active');
  assert.equal(snapshot.freshness, 'fresh');
  assert.equal(snapshot.latest.sequence, 3);
  await call('crew', trip + '/fixes', 200, fix(2));
  await call('crew', trip + '/end', 200, { captureSession, finalSequence: 3 });
  assert.equal((await call('g', trip + '/students/kid', 200, undefined, 'GET')).status, 'completed');

  // finalSequence 0: a trip started and ended with no fixes completes cleanly.
  const empty = '/' + (await call('disp', '', 201, { ...plan, tripId: randomUUID() })).tripId;
  const emptySession = (await call('crew', empty + '/start', 200)).captureSession;
  await call('crew', empty + '/end', 409, { captureSession: emptySession, finalSequence: 1 });
  assert.deepEqual(await call('crew', empty + '/end', 200, { captureSession: emptySession, finalSequence: 0 }), { status: 'completed' });
  assert.deepEqual(await call('crew', empty + '/end', 200, { captureSession: emptySession, finalSequence: 0 }), { status: 'completed' });
  assert.equal((await call('g', empty + '/students/kid', 200, undefined, 'GET')).freshness, 'completed');

  assert.deepEqual(errors, []);
});
