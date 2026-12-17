import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import pg from 'pg';
import { createHttpServer } from '../../apps/api/src/http-server.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { pushTokenHttp } from '../../apps/api/src/notifications/http.ts';
import { checkReceipts, dispatchDue, MAX_ATTEMPTS } from '../../apps/api/src/notifications/outbox.ts';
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
    INSERT INTO school_members (school_id, user_id, role, revoked_at, revoked_by, revoke_reason) VALUES
      ('s1','disp','dispatcher',NULL,NULL,NULL), ('s1','c1','crew',NULL,NULL,NULL), ('s1','g1','guardian',NULL,NULL,NULL),
      ('s1','g2','guardian',now(),'operator:test','test'), ('s1','g3','guardian',NULL,NULL,NULL), ('s2','gx','guardian',NULL,NULL,NULL);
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
  const outbox = async () => (await setup.query(`SELECT kind FROM "${schema}".notification_outbox ORDER BY id`)).rows;
  const deliveries = async () => (await setup.query(`SELECT d.token, o.kind, d.status, d.attempts, d.last_error FROM "${schema}".notification_deliveries d JOIN "${schema}".notification_outbox o ON o.id = d.outbox_id ORDER BY d.id`)).rows;
  const due = () => setup.query(`UPDATE "${schema}".notification_deliveries SET next_attempt_at = now() WHERE status = 'pending'`);
  const zero = { fannedOut: 0, sent: 0, retrying: 0, failed: 0, expired: 0 };

  await t.test('token registration validates and requires sign-in', async () => {
    assert.equal((await fetch(origin + '/v1/push-tokens', { method: 'PUT', body: '{}' })).status, 401);
    assert.equal((await call('g1', 'guardian', '/v1/push-tokens', 'PUT', { token: 'has space', platform: 'android' })).status, 400);
    assert.equal((await call('g1', 'guardian', '/v1/push-tokens', 'PUT', { token: 'tok', platform: 'symbian' })).status, 400);
    assert.equal((await call('g1', 'guardian', '/v1/push-tokens', 'GET')).status, 405);
    assert.equal((await call('c1', 'crew', '/v1/push-tokens', 'PUT', { token: 'tok-c', platform: 'android' })).status, 403);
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
    assert.deepEqual(await dispatchDue(pool, notifier), { ...zero, fannedOut: 1, sent: 1 });
    assert.deepEqual(sent.map(m => m.to), ['tok-g1'], 'revoked g2, unlinked g3, other-school gx excluded');
    assert.deepEqual(sent[0].data, { kind: 'trip_started', schoolId: 's1', tripId: TRIP, studentIds: ['stu1', 'stu2'] });
    assert(!JSON.stringify(sent[0]).match(/lat|lon/i), 'no location in the payload');
    assert.deepEqual(await dispatchDue(pool, notifier), zero, 'never sent twice');
  });

  await t.test('partial failure retries only the failed device; rate limits are retried, not lost', async () => {
    // Second guardian device on the same trip student.
    await register('g1', 'tok-g1-tablet');
    const start = await call('c1', 'crew', `/v1/trips/${TRIP}/start`, 'POST');
    await call('c1', 'crew', `/v1/trips/${TRIP}/end`, 'POST', { captureSession: start.body.captureSession, finalSequence: 0 });
    const sentTo = [];
    const flaky = { async send(messages) { sentTo.push(...messages.map(m => m.to));
      return messages.map(m => m.to === 'tok-g1' ? { ok: true } : { ok: false, unregistered: false, error: 'MessageRateExceeded' }); } };
    assert.deepEqual(await dispatchDue(pool, flaky), { ...zero, fannedOut: 1, sent: 1, retrying: 1 });
    await due();
    const ok = { async send(messages) { sentTo.push(...messages.map(m => m.to)); return messages.map(() => ({ ok: true })); } };
    assert.deepEqual(await dispatchDue(pool, ok), { ...zero, sent: 1 });
    assert.deepEqual(sentTo, ['tok-g1', 'tok-g1-tablet', 'tok-g1-tablet'], 'the delivered device is not sent twice');
    const ended = (await deliveries()).filter(d => d.kind === 'trip_ended');
    assert.deepEqual(ended.map(d => [d.token, d.status, d.attempts]), [['tok-g1', 'sent', 1], ['tok-g1-tablet', 'sent', 2]]);
  });

  await t.test('transport failure backs off; unregistered tokens are removed; gives up after MAX_ATTEMPTS', async () => {
    await setup.query(`UPDATE "${schema}".notification_deliveries SET status = 'pending', attempts = 0, next_attempt_at = now() WHERE token = 'tok-g1-tablet' AND status = 'sent' AND outbox_id = (SELECT max(id) FROM "${schema}".notification_outbox)`);
    const down = { async send() { throw new Error('network down'); } };
    assert.deepEqual(await dispatchDue(pool, down), { ...zero, retrying: 1 });
    assert.deepEqual(await dispatchDue(pool, down), zero, 'waits for backoff');
    for (let i = 2; i <= MAX_ATTEMPTS; i++) { await due(); await dispatchDue(pool, down); }
    assert.equal((await deliveries()).at(-1).status, 'failed', 'gave up');
    await setup.query(`UPDATE "${schema}".notification_deliveries SET status = 'pending', attempts = 0, next_attempt_at = now() WHERE token = 'tok-g1-tablet'`);
    const gone = { async send(messages) { return messages.map(() => ({ ok: false, unregistered: true, error: 'DeviceNotRegistered' })); } };
    const r = await dispatchDue(pool, gone);
    assert(r.failed >= 1);
    assert.equal((await setup.query(`SELECT count(*)::int AS n FROM "${schema}".push_tokens WHERE token = 'tok-g1-tablet'`)).rows[0].n, 0);
  });

  await t.test('a token handed to another user does not receive the previous owner alert', async () => {
    await setup.query(`DELETE FROM "${schema}".notification_deliveries; UPDATE "${schema}".notification_outbox SET fanned_out_at = NULL, created_at = now()`);
    await register('g1', 'tok-shared');
    // Fan out only: block sending by leasing every delivery right after fan-out.
    await dispatchDue(pool, { async send(m) { return m.map(() => ({ ok: false, unregistered: false, error: 'hold' })); } });
    await register('g3', 'tok-shared'); // phone handed to another guardian
    await setup.query(`UPDATE "${schema}".notification_deliveries SET next_attempt_at = now(), locked_until = NULL`);
    const sent = [];
    await dispatchDue(pool, { async send(m) { sent.push(...m.map(x => x.to)); return m.map(() => ({ ok: true })); } });
    assert(!sent.includes('tok-shared'), 'moved token is not sent the old owner alert');
    assert.equal((await setup.query(`SELECT status FROM "${schema}".notification_deliveries WHERE token = 'tok-shared' LIMIT 1`)).rows[0].status, 'expired');
  });

  await t.test('late alerts expire instead of sending; a lost lease is re-sent', async () => {
    await register('g1', 'tok-new');
    await setup.query(`DELETE FROM "${schema}".notification_deliveries; UPDATE "${schema}".notification_outbox SET fanned_out_at = NULL`);
    const never = { async send() { throw new Error('must not be called'); } };
    await setup.query(`UPDATE "${schema}".notification_outbox SET created_at = now() - interval '1 hour'`);
    const r = await dispatchDue(pool, never);
    assert.equal(r.expired, (await deliveries()).length);
    assert(r.expired > 0);
    // Lease: a claimed but never-recorded delivery (crash) becomes claimable after locked_until.
    await setup.query(`UPDATE "${schema}".notification_outbox SET created_at = now(); UPDATE "${schema}".notification_deliveries SET status = 'pending', locked_until = now() + interval '1 minute'`);
    const ok = { async send(messages) { return messages.map(() => ({ ok: true })); } };
    assert.equal((await dispatchDue(pool, ok)).sent, 0, 'leased rows are skipped');
    await setup.query(`UPDATE "${schema}".notification_deliveries SET locked_until = now() - interval '1 second'`);
    assert(((await dispatchDue(pool, ok)).sent) > 0, 'expired lease is re-claimed');
  });

  await t.test('receipts: unregistered devices are removed, refused pushes fail, missing receipts give up after a day', async () => {
    await register('g1', 'tok-r1');
    await register('g3', 'tok-r2');
    await register('g3', 'tok-r3');
    await setup.query(`DELETE FROM "${schema}".notification_deliveries; UPDATE "${schema}".notification_outbox SET fanned_out_at = NULL, created_at = now()`);
    let n = 0;
    await dispatchDue(pool, { async send(m) { return m.map(() => ({ ok: true, ticketId: 'tk' + n++ })); } });
    const sent = (await setup.query(`SELECT id, token, ticket_id FROM "${schema}".notification_deliveries WHERE status = 'sent' ORDER BY id`)).rows;
    assert(sent.length >= 3 && sent.every(d => d.ticket_id), 'ticket ids are kept');
    const pending = sent.find(d => !['tok-r1', 'tok-r2', 'tok-r3'].includes(d.token));
    const asked = [];
    const notifier = { async send() { throw new Error('not used'); }, async receipts(ids) {
      asked.push(...ids);
      return Object.fromEntries(sent.filter(d => ids.includes(d.ticket_id) && d !== pending).map(d => [d.ticket_id,
        d.token === 'tok-r1' || d.token === 'tok-r3' ? { ok: false, unregistered: true, error: 'DeviceNotRegistered' }
          : d.token === 'tok-r2' ? { ok: false, unregistered: false, error: 'MessageTooBig' } : { ok: true }]));
    } };
    assert.deepEqual(await checkReceipts(pool, notifier), { checked: 0, failed: 0 });
    assert.equal(asked.length, 0, 'not asked before receipts are ready');
    await setup.query(`UPDATE "${schema}".notification_deliveries SET sent_at = now() - interval '20 minutes'; UPDATE "${schema}".push_tokens SET updated_at = now() - interval '1 hour'`);
    await register('g3', 'tok-r3'); // the app registered the same token again after the send
    const failing = sent.filter(d => ['tok-r1', 'tok-r2', 'tok-r3'].includes(d.token)).length;
    assert.deepEqual(await checkReceipts(pool, notifier), { checked: sent.length - 1, failed: failing });
    const after = async () => Object.fromEntries((await setup.query(`SELECT id, status, receipt FROM "${schema}".notification_deliveries`)).rows.map(r => [r.id, [r.status, r.receipt]]));
    const rows = await after();
    for (const d of sent) {
      const want = d === pending ? ['sent', null] : d.token === 'tok-r1' || d.token === 'tok-r3' ? ['failed', 'DeviceNotRegistered'] : d.token === 'tok-r2' ? ['failed', 'MessageTooBig'] : ['sent', 'ok'];
      assert.deepEqual(rows[d.id], want, d.token);
    }
    const tokens = (await setup.query(`SELECT token FROM "${schema}".push_tokens WHERE token IN ('tok-r1', 'tok-r2', 'tok-r3') ORDER BY token`)).rows.map(r => r.token);
    assert.deepEqual(tokens, ['tok-r2', 'tok-r3'], 'only the unregistered token is removed, not one registered again since');
    const askedAt = async () => (await setup.query(`SELECT receipt_asked_at IS NOT NULL AS a FROM "${schema}".notification_deliveries WHERE id = $1`, [pending.id])).rows[0].a;
    assert.equal(await askedAt(), true, 'an unanswered row goes to the back of the queue');
    assert.deepEqual(await checkReceipts(pool, notifier), { checked: 0, failed: 0 }, 'an unanswered receipt waits');
    await setup.query(`UPDATE "${schema}".notification_deliveries SET sent_at = now() - interval '25 hours' WHERE id = $1`, [pending.id]);
    assert.deepEqual(await checkReceipts(pool, notifier), { checked: 1, failed: 0 });
    assert.deepEqual((await after())[pending.id], ['sent', 'unavailable']);
    assert.deepEqual(await checkReceipts(pool, {}), { checked: 0, failed: 0 }, 'a notifier without receipts is skipped');
  });
});

test('expo notifier maps tickets and fails on transport errors', async () => {
  const calls = [];
  const ok = expoNotifier({ accessToken: 'at', fetchImpl: async (url, init) => {
    calls.push({ url, init });
    return url.endsWith('/getReceipts')
      ? Response.json({ data: { r1: { status: 'ok' }, r2: { status: 'error', message: 'too big', details: { error: 'MessageTooBig' } } } })
      : Response.json({ data: [{ status: 'ok', id: 'r1' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] });
  } });
  const results = await ok.send([{ to: 'a', title: 't', body: 'b', data: {} }, { to: 'b', title: 't', body: 'b', data: {} }]);
  assert.deepEqual(results, [{ ok: true, ticketId: 'r1' }, { ok: false, unregistered: true, error: 'DeviceNotRegistered' }]);
  assert.deepEqual(await ok.receipts(['r1', 'r2', 'r3']), { r1: { ok: true }, r2: { ok: false, unregistered: false, error: 'MessageTooBig' } });
  assert.deepEqual(JSON.parse(calls[1].init.body), { ids: ['r1', 'r2', 'r3'] });
  assert.equal(calls[1].init.headers.authorization, 'Bearer at');
  await assert.rejects(expoNotifier({ fetchImpl: async () => Response.json({ data: [] }) }).receipts(['x']), /unexpected/);
  assert.equal(calls[0].url, 'https://exp.host/--/api/v2/push/send');
  assert.equal(calls[0].init.headers.authorization, 'Bearer at');
  const down = expoNotifier({ fetchImpl: async () => new Response('', { status: 503 }) });
  await assert.rejects(down.send([{ to: 'a', title: 't', body: 'b', data: {} }]), /503/);
  const short = expoNotifier({ fetchImpl: async () => Response.json({ data: [] }) });
  await assert.rejects(short.send([{ to: 'a', title: 't', body: 'b', data: {} }]), /unexpected/);
});
