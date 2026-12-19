import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { buildServer } from '../../apps/api/src/main.ts';
import { setupSchema, schemaUrl } from '../helpers/db.mjs';

async function listen(t, env) {
  const { server, pool } = buildServer(env);
  t.after(() => pool.end().catch(() => {}));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    pool,
    hit: async (path, init) => { const r = await fetch(origin + path, init); await r.text(); return r.status; },
    json: async (path, init) => { const r = await fetch(origin + path, init); return { status: r.status, body: await r.json() }; },
  };
}

test('buildServer serves health, readiness, and a fixture-authed trip', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu','1')`);

  const { hit, json } = await listen(t, { DATABASE_URL: schemaUrl(connectionString, schema), AUTH_MODE: 'fixture' });
  assert.equal(await hit('/healthz'), 200);
  // /v1/me: memberships across schools, no school header needed; revoked roles excluded.
  await setup.query(`INSERT INTO schools VALUES ('s2');
    INSERT INTO school_members (school_id, user_id, role, revoked_at, revoked_by, revoke_reason) VALUES ('s2','crew','guardian',NULL,NULL,NULL), ('s2','crew','dispatcher',now(),'operator:test','test')`);
  assert.deepEqual(await json('/v1/me', { headers: { 'x-test-user': 'crew' } }),
    { status: 200, body: { memberships: [{ schoolId: 's1', role: 'crew', schoolName: null }, { schoolId: 's2', role: 'guardian', schoolName: null }] } });
  assert.deepEqual(await json('/v1/me', { headers: { 'x-test-user': 'nobody' } }), { status: 200, body: { memberships: [] } });
  assert.equal(await hit('/v1/me'), 401);
  assert.equal(await hit('/v1/me', { method: 'POST', headers: { 'x-test-user': 'crew' } }), 405);
  assert.equal(await hit('/readyz'), 200);
  assert.equal(await hit('/v1/trips', { method: 'POST', body: '{}' }), 401, 'no identity');
  assert.equal(await hit('/v1/trips', {
    method: 'POST',
    headers: { 'x-test-user': 'disp', 'x-test-school': 's1', 'x-test-role': 'dispatcher', 'content-type': 'application/json' },
    body: JSON.stringify({ tripId: randomUUID(), serviceDate: '2026-11-28', crewId: 'crew', studentIds: ['stu'] }),
  }), 201, 'fixture-authed dispatcher publishes');
});

test('readyz returns 503 when the database pool is unreachable', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  const { pool, hit } = await listen(t, { DATABASE_URL: schemaUrl(connectionString, schema), AUTH_MODE: 'fixture' });
  assert.equal(await hit('/readyz'), 200, 'ready while the pool is live');
  await pool.end();
  assert.equal(await hit('/readyz'), 503, 'unready once the pool is closed');
});

test('buildServer refuses an unset AUTH_MODE and fixture auth under production', () => {
  assert.throws(() => buildServer({ DATABASE_URL: 'postgres://x/y' }), /AUTH_MODE must be/);
  assert.throws(() => buildServer({ DATABASE_URL: 'postgres://x/y', AUTH_MODE: 'fixture', NODE_ENV: 'production' }),
    /not allowed under NODE_ENV=production/);
  assert.throws(() => buildServer({ DATABASE_URL: 'postgres://x/y', AUTH_MODE: 'oidc', OIDC_ISSUER: 'https://i', OIDC_JWKS_URI: 'https://i/jwks', OIDC_AUDIENCE: 'a' }),
    /INVITE_CODE_KEY is required/, 'production needs the invite code key');
});
