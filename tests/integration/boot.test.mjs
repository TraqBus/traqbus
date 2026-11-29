import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { buildServer } from '../../apps/api/src/main.ts';
import { setupSchema, schemaUrl } from '../helpers/db.mjs';

test('buildServer serves health, readiness, and a fixture-authed trip', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu','1')`);

  const { server, pool } = buildServer({
    DATABASE_URL: schemaUrl(connectionString, schema),
    AUTH_MODE: 'fixture',
  });
  t.after(() => pool.end());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  // Consume every body so undici releases the connection and server.close resolves.
  const hit = async (path, init) => { const r = await fetch(origin + path, init); await r.text(); return r.status; };

  assert.equal(await hit('/healthz'), 200);
  assert.equal(await hit('/readyz'), 200);
  assert.equal(await hit('/v1/trips', { method: 'POST', body: '{}' }), 401, 'no identity');
  assert.equal(await hit('/v1/trips', {
    method: 'POST',
    headers: { 'x-test-user': 'disp', 'x-test-school': 's1', 'content-type': 'application/json' },
    body: JSON.stringify({ tripId: randomUUID(), serviceDate: '2026-11-28', crewId: 'crew', studentIds: ['stu'] }),
  }), 201, 'fixture-authed dispatcher publishes');
});

test('buildServer refuses fixture auth under NODE_ENV=production', () => {
  assert.throws(() => buildServer({ DATABASE_URL: 'postgres://x/y', AUTH_MODE: 'fixture', NODE_ENV: 'production' }),
    /not allowed under NODE_ENV=production/);
});
