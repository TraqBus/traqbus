import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import pg from 'pg';
import { createHttpServer } from '../../apps/api/src/http-server.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { pushTokenHttp } from '../../apps/api/src/notifications/http.ts';
import { dispatchDue, MAX_ATTEMPTS } from '../../apps/api/src/notifications/outbox.ts';
import { expoNotifier } from '../../apps/api/src/notifications/expo.ts';
import { setupSchema, schemaUrl } from '../helpers/db.mjs';

const TRIP = '44444444-4444-4444-8444-444444444444';

test('push notifications: token registration, transactional outbox, delivery and retry', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  await setup.query(`
    INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu1','1'), ('s1','stu2','2'), ('s1','stu3','3'), ('s2','stuX','9');
    INSERT INTO school_members (school_id, user_id, role, revoked_at) VALUES
      ('s1','disp','dispatcher',NULL), ('s1','c1','crew',NULL), ('s1','g1','guardian',NULL),
      ('s1','g2','guardian',now()), ('s1','g3','guardian',NULL), ('s2','gx','guardian',NULL);
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES
      ('s1','stu1','g1'), ('s1','stu2','g1'), ('s1','stu2','g2'), ('s1','stu3','g3'), ('s2','stuX','gx');
  `);
  const pool = new pg.Pool({ connectionString: schemaUrl(connectionString, schema) });
  t.after(() => pool.end());
  const auth = fixtureAuthenticate(pool);
  const trips = tripHttp(postgresTrips(pool), auth, () => {});
  const tokens = pushTokenHttp(pool, auth, () => {});
  const server = createHttpServer(req => new URL(req.url).pathname === '/v1/push-tokens' ? tokens(req) : trips(req));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function call(user, role, path, method = 'GET', body, school = 's1') {
    const response = await fetch(origin + path, {
      method,
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  const register = (user, token, school = 's1') => call(user, 'guardian', '/v1/push-tokens', 'PUT', { token, platform: 'android' }, school);
  const outbox = async () => (await setup.query(`SELECT kind, sent_at IS NOT NULL AS sent, attempts, last_error FROM "${schema}".notification_outbox ORDER BY id`)).rows;

  await t.test('token registration validates and requires sign-in', async () => {
    assert.equal((await fetch(origin + '/v1/push-tokens', { method: 'PUT', body: '{}' })).status, 401);
    assert.equal((await call('g1', 'guardian', '/v1/push-tokens', 'PUT', { token: 'has space', platform: 'android' })).status, 400);
    assert.equal((await call('g1', 'guardian', '/v1/push-tokens', 'PUT', { token: 'tok', platform: 'symbian' })).status, 400);
    assert.equal((await call('g1', 'guardian', '/v1/push-tokens', 'GET')).status, 405);
    assert.deepEqual((await register('g1', 'tok-g1')).body, { registered: true });
    assert.equal((await register('g1', 'tok-g1')).status, 200, 'idempotent');
    await register('g2', 'tok-g2');
    await register('g3', 'tok-g3-old');
    await register('gx', 'tok-gx', 's2');
    // Another user cannot delete someone else's token.
    assert.deepEqual((await call('g3', 'guardian', '/v1/push-tokens', 'DELETE', { token: 'tok-g1' })).body, { removed: false });
    assert.deepEqual((await call('g3', 'guardian', '/v1/push-tokens', 'DELETE', { token: 'tok-g3-old' })).body, { removed: true });
    await register('g3', 'tok-g3');
  });

  await t.test('start and end enqueue exactly one event each, in the trip transaction', async () => {
    assert.equal((await call('disp', 'dispatcher', '/v1/trips', 'POST',
      { tripId: TRIP, serviceDate: '2026-12-10', crewId: 'c1', studentIds: ['stu1', 'stu2'] })).status, 201);
    assert.deepEqual(await outbox(), [], 'publishing does not notify');
    const start = await call('c1', 'crew', `/v1/trips/${TRIP}/start`, 'POST');
    await call('c1', 'crew', `/v1/trips/${TRIP}/start`, 'POST');
    assert.deepEqual((await outbox()).map(r => r.kind), ['trip_started'], 'restart is idempotent');
    // A rejected end (wrong final sequence) rolls back and enqueues nothing.
    assert.equal((await call('c1', 'crew', `/v1/trips/${TRIP}/end`, 'POST', { captureSession: start.body.captureSession, finalSequence: 5 })).status, 409);
    assert.deepEqual((await outbox()).map(r => r.kind), ['trip_started']);
  });

  await t.test('delivery reaches only active linked guardians, once, without location', async () => {
    const sent = [];
    const notifier = { async send(messages) { sent.push(...messages); return messages.map(() => ({ ok: true })); } };
    assert.deepEqual(await dispatchDue(pool, notifier), { sent: 1, failed: 0, expired: 0 });
    assert.deepEqual(sent.map(m => m.to), ['tok-g1'], 'revoked g2, unlinked g3, other-school gx excluded');
    assert.deepEqual(sent[0].data, { kind: 'trip_started', schoolId: 's1', tripId: TRIP, studentIds: ['stu1', 'stu2'] });
    assert(!JSON.stringify(sent[0]).match(/lat|lon/i), 'no location in the payload');
    assert.deepEqual(await dispatchDue(pool, notifier), { sent: 0, failed: 0, expired: 0 }, 'never sent twice');
  });

  await t.test('transport failure retries with backoff; unregistered tokens are removed', async () => {
    const start = await call('c1', 'crew', `/v1/trips/${TRIP}/start`, 'POST');
    await call('c1', 'crew', `/v1/trips/${TRIP}/end`, 'POST', { captureSession: start.body.captureSession, finalSequence: 0 });
    const down = { async send() { throw new Error('network down'); } };
    assert.deepEqual(await dispatchDue(pool, down), { sent: 0, failed: 1, expired: 0 });
    assert.deepEqual(await dispatchDue(pool, down), { sent: 0, failed: 0, expired: 0 }, 'waits for backoff');
    await setup.query(`UPDATE "${schema}".notification_outbox SET next_attempt_at = now() WHERE sent_at IS NULL`);
    const gone = { async send(messages) { return messages.map(() => ({ ok: false, unregistered: true, error: 'DeviceNotRegistered' })); } };
    assert.deepEqual(await dispatchDue(pool, gone), { sent: 1, failed: 0, expired: 0 });
    const ended = (await outbox()).at(-1);
    assert.equal(ended.kind, 'trip_ended');
    assert.equal(ended.attempts, 2);
    assert.equal((await setup.query(`SELECT count(*)::int AS n FROM "${schema}".push_tokens WHERE token = 'tok-g1'`)).rows[0].n, 0);
  });

  await t.test('gives up after MAX_ATTEMPTS and expires late alerts', async () => {
    await setup.query(`INSERT INTO "${schema}".notification_outbox (school_id, trip_id, kind, attempts) VALUES ('s1', '${TRIP}', 'trip_ended', 0)
      ON CONFLICT (school_id, trip_id, kind) DO UPDATE SET sent_at = NULL, attempts = ${MAX_ATTEMPTS}, next_attempt_at = now()`);
    const never = { async send() { throw new Error('must not be called'); } };
    assert.deepEqual(await dispatchDue(pool, never), { sent: 0, failed: 0, expired: 0 });
    await setup.query(`UPDATE "${schema}".notification_outbox SET attempts = 0, created_at = now() - interval '1 hour' WHERE kind = 'trip_ended'`);
    assert.deepEqual(await dispatchDue(pool, never), { sent: 0, failed: 0, expired: 1 });
  });
});

test('expo notifier maps tickets and fails on transport errors', async () => {
  const calls = [];
  const ok = expoNotifier({ accessToken: 'at', fetchImpl: async (url, init) => {
    calls.push({ url, init });
    return Response.json({ data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] });
  } });
  const results = await ok.send([{ to: 'a', title: 't', body: 'b', data: {} }, { to: 'b', title: 't', body: 'b', data: {} }]);
  assert.deepEqual(results, [{ ok: true }, { ok: false, unregistered: true, error: 'DeviceNotRegistered' }]);
  assert.equal(calls[0].url, 'https://exp.host/--/api/v2/push/send');
  assert.equal(calls[0].init.headers.authorization, 'Bearer at');
  const down = expoNotifier({ fetchImpl: async () => new Response('', { status: 503 }) });
  await assert.rejects(down.send([{ to: 'a', title: 't', body: 'b', data: {} }]), /503/);
  const short = expoNotifier({ fetchImpl: async () => Response.json({ data: [] }) });
  await assert.rejects(short.send([{ to: 'a', title: 't', body: 'b', data: {} }]), /unexpected/);
});
