import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { oidcAuthenticate, fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { setupSchema, schemaUrl } from '../helpers/db.mjs';

test('authenticate resolves the DB role and validates OIDC tokens', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role)
      VALUES ('s1','acct-1','dispatcher'), ('s1','acct-2','crew');
    UPDATE school_members SET revoked_at = now() WHERE user_id = 'acct-2'`);
  const pool = new pg.Pool({ connectionString: schemaUrl(connectionString, schema) });
  t.after(() => pool.end());
  const req = headers => new Request('http://x/v1/trips', { headers });

  // Fixture mode: identity from headers, role from the DB.
  const fx = fixtureAuthenticate(pool);
  assert.deepEqual(await fx(req({ 'x-test-user': 'acct-1', 'x-test-school': 's1' })),
    { userId: 'acct-1', schoolId: 's1', role: 'dispatcher' });
  assert.equal(await fx(req({ 'x-test-user': 'acct-2', 'x-test-school': 's1' })), undefined, 'revoked member denied');
  assert.equal(await fx(req({ 'x-test-user': 'nobody', 'x-test-school': 's1' })), undefined, 'unknown account denied');
  assert.equal(await fx(req({ 'x-test-school': 's1' })), undefined, 'missing identity denied');

  // OIDC mode: token validated against a local JWKS; role still from the DB.
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }] });
  const issuer = 'https://idp.test';
  const audience = 'traqbus';
  const sign = (claims, aud = audience) => new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(issuer).setAudience(aud).setExpirationTime('5m').sign(privateKey);
  const auth = oidcAuthenticate(pool, { issuer, audience, jwksUri: 'unused' }, jwks);
  const bearer = (token, school = 's1') => req({ authorization: `Bearer ${token}`, 'traqbus-school': school });
  const token = await sign({ sub: 'acct-1' });

  assert.deepEqual(await auth(bearer(token)), { userId: 'acct-1', schoolId: 's1', role: 'dispatcher' }, 'valid token + membership');
  assert.equal(await auth(bearer(token, 's2')), undefined, 'no membership in the requested school');
  assert.equal(await auth(bearer('not-a-jwt')), undefined, 'malformed token denied');
  assert.equal(await auth(bearer(await sign({ sub: 'acct-1' }, 'other-aud'))), undefined, 'wrong audience denied');
  assert.equal(await auth(req({ authorization: `Bearer ${token}` })), undefined, 'missing school header denied');
  assert.equal(await auth(req({ 'traqbus-school': 's1' })), undefined, 'missing token denied');
});
