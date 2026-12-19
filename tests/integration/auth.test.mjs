import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { oidcAuthenticate, oidcIdentify, fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { setupSchema, schemaUrl } from '../helpers/db.mjs';

test('authenticate resolves the exact DB role and validates OIDC tokens', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  // acct-1 dispatcher; acct-2 crew but revoked; acct-3 is BOTH guardian and crew.
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','acct-1','dispatcher'), ('s1','acct-2','crew'), ('s1','acct-3','guardian'), ('s1','acct-3','crew');
    UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:test', revoke_reason = 'test' WHERE user_id = 'acct-2';
    INSERT INTO identities (issuer, subject, user_id) VALUES
      ('https://idp.test','acct-1','acct-1'), ('https://idp.test','user_2abcClerk','acct-3'),
      ('https://other-idp.test','acct-1','acct-1')`);
  const pool = new pg.Pool({ connectionString: schemaUrl(connectionString, schema) });
  t.after(() => pool.end());
  const req = headers => new Request('http://x/v1/trips', { headers });

  // Fixture mode: identity + acting role from headers, membership from the DB.
  const fx = fixtureAuthenticate(pool);
  const fixReq = (user, school, role) => req({ 'x-test-user': user, 'x-test-school': school, 'x-test-role': role });
  assert.deepEqual(await fx(fixReq('acct-1', 's1', 'dispatcher')), { userId: 'acct-1', schoolId: 's1', role: 'dispatcher', office: 'admin' });
  assert.equal(await fx(fixReq('acct-1', 's1', 'crew')), undefined, 'role not held is denied');
  assert.equal(await fx(fixReq('acct-2', 's1', 'crew')), undefined, 'revoked member denied');
  assert.equal(await fx(fixReq('nobody', 's1', 'crew')), undefined, 'unknown account denied');
  assert.equal(await fx(req({ 'x-test-user': 'acct-1', 'x-test-school': 's1' })), undefined, 'missing role denied');
  assert.equal(await fx(fixReq('acct-1', 's1', 'superadmin')), undefined, 'unknown role denied');
  // Multi-role: acct-3 resolves to whichever held role it acts as.
  assert.deepEqual(await fx(fixReq('acct-3', 's1', 'guardian')), { userId: 'acct-3', schoolId: 's1', role: 'guardian' });
  assert.deepEqual(await fx(fixReq('acct-3', 's1', 'crew')), { userId: 'acct-3', schoolId: 's1', role: 'crew' });

  // OIDC mode. a = trusted key, b = untrusted key for the bad-signature case.
  const a = await generateKeyPair('RS256');
  const b = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(a.publicKey)), kid: 'k1', alg: 'RS256' }] });
  const issuer = 'https://idp.test';
  const audience = 'traqbus';
  const sign = (claims, { key = a.privateKey, iss = issuer, aud = audience, exp = '5m' } = {}) =>
    new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(iss).setAudience(aud).setExpirationTime(exp).sign(key);
  const auth = oidcAuthenticate(pool, { issuer, audience, jwksUri: 'unused' }, jwks);
  const bearer = (token, school = 's1', role = 'dispatcher') =>
    req({ authorization: `Bearer ${token}`, 'traqbus-school': school, 'traqbus-role': role });
  const token = await sign({ sub: 'acct-1' });

  assert.deepEqual(await auth(bearer(token)), { userId: 'acct-1', schoolId: 's1', role: 'dispatcher', office: 'admin' }, 'valid token');
  assert.equal(await auth(bearer(token, 's1', 'crew')), undefined, 'role not held denied');
  assert.equal(await auth(bearer(token, 's2')), undefined, 'no membership in requested school');
  assert.equal(await auth(bearer('not-a-jwt')), undefined, 'malformed token');
  assert.equal(await auth(bearer(await sign({ sub: 'acct-1' }, { aud: 'other' }))), undefined, 'wrong audience');
  assert.equal(await auth(bearer(await sign({ sub: 'acct-1' }, { iss: 'https://evil.test' }))), undefined, 'wrong issuer');
  assert.equal(await auth(bearer(await sign({ sub: 'acct-1' }, { exp: Math.floor(Date.now() / 1000) - 60 }))), undefined, 'expired token');
  assert.equal(await auth(bearer(await sign({ sub: 'acct-1' }, { key: b.privateKey }))), undefined, 'bad signature');
  assert.equal(await auth(bearer(await sign({}))), undefined, 'missing sub');
  assert.equal(await auth(req({ authorization: `Bearer ${token}`, 'traqbus-role': 'dispatcher' })), undefined, 'missing school');
  assert.equal(await auth(req({ 'traqbus-school': 's1', 'traqbus-role': 'dispatcher' })), undefined, 'missing token');
  // Identity mapping: the provider subject resolves to our internal id; unmapped subjects fail.
  assert.deepEqual(await auth(bearer(await sign({ sub: 'user_2abcClerk' }), 's1', 'guardian')),
    { userId: 'acct-3', schoolId: 's1', role: 'guardian' }, 'provider subject maps to the internal user id');
  assert.equal(await auth(bearer(await sign({ sub: 'acct-3' }), 's1', 'guardian')), undefined, 'an unmapped subject is not a user id');
  // Issuer isolation: the same subject under another issuer uses that issuer's rows only.
  const other = oidcAuthenticate(pool, { issuer: 'https://other-idp.test', audience, jwksUri: 'unused' }, jwks);
  assert.deepEqual(await other(bearer(await sign({ sub: 'acct-1' }, { iss: 'https://other-idp.test' }))),
    { userId: 'acct-1', schoolId: 's1', role: 'dispatcher', office: 'admin' }, 'second issuer resolves via its own mapping');
  assert.equal(await other(bearer(await sign({ sub: 'user_2abcClerk' }, { iss: 'https://other-idp.test' }), 's1', 'guardian')),
    undefined, 'first issuer mapping does not leak to the second');
  // identify: who is calling, without a school header.
  const identify = oidcIdentify(pool, { issuer, audience, jwksUri: 'unused' }, jwks);
  const tokenOnly = async claims => req({ authorization: `Bearer ${await sign(claims)}` });
  assert.equal(await identify(await tokenOnly({ sub: 'user_2abcClerk' })), 'acct-3', 'subject maps to the internal id');
  assert.equal(await identify(await tokenOnly({ sub: 'acct-3' })), undefined, 'unmapped subject');
  assert.equal(await identify(req({ authorization: 'Bearer not-a-jwt' })), undefined, 'bad token');
  await setup.query("UPDATE identities SET disabled_at = now() WHERE subject = 'user_2abcClerk'");
  assert.equal(await identify(await tokenOnly({ sub: 'user_2abcClerk' })), undefined, 'disabled login');
  assert.equal(await auth(bearer(await sign({ sub: 'user_2abcClerk' }), 's1', 'guardian')), undefined, 'disabled login denied');
});

test('oidcAuthenticate verifies azp when authorizedParties is set (Clerk no-aud path)', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','acct-1','dispatcher');
    INSERT INTO identities (issuer, subject, user_id) VALUES ('https://idp.test','acct-1','acct-1')`);
  const pool = new pg.Pool({ connectionString: schemaUrl(connectionString, schema) });
  t.after(() => pool.end());
  const a = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(a.publicKey)), kid: 'k1', alg: 'RS256' }] });
  const issuer = 'https://idp.test';
  // No audience configured; verify azp instead (tokens here carry no aud).
  const auth = oidcAuthenticate(pool, { issuer, jwksUri: 'unused', authorizedParties: ['https://app.traqbus'] }, jwks);
  const sign = azp => new SignJWT({ sub: 'acct-1', ...(azp ? { azp } : {}) })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(issuer).setExpirationTime('5m').sign(a.privateKey);
  const bearer = token => new Request('http://x', { headers: { authorization: `Bearer ${token}`, 'traqbus-school': 's1', 'traqbus-role': 'dispatcher' } });
  assert.deepEqual(await auth(bearer(await sign('https://app.traqbus'))), { userId: 'acct-1', schoolId: 's1', role: 'dispatcher', office: 'admin' }, 'allowed azp');
  assert.equal(await auth(bearer(await sign('https://evil.app'))), undefined, 'wrong azp denied');
  assert.equal(await auth(bearer(await sign(undefined))), undefined, 'missing azp denied');
});
