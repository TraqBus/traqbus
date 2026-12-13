import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { complianceHttp } from '../../apps/api/src/compliance/http.ts';
import { profileStore } from '../../apps/api/src/compliance/profiles.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

async function school(t) {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','mum','guardian'), ('s2','disp2','dispatcher');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','DL01AB1234'), ('s1','bus2','DL01AB0001'), ('s2','bus9','HR26X9999')`);
  return { setup, pool };
}

function caller(handler) {
  return async (user, school, role, method, path, body) => {
    const res = await handler(new Request('http://x' + path, {
      method, body: body && JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json() };
  };
}

const fitness = { kind: 'fitness', number: 'FC-1', issueDate: '2026-01-10', expiryDate: '2027-01-09' };

test('compliance profiles: save revisions, list, clear; dispatcher of the school only; kept', async t => {
  const { setup, pool } = await school(t);
  const call = caller(complianceHttp({ profiles: profileStore(pool) }, fixtureAuthenticate(pool), error => { throw error; }));
  const disp = (m, p, b) => call('disp', 's1', 'dispatcher', m, p, b);

  let list = await disp('GET', '/v1/compliance');
  assert.equal(list.status, 200);
  assert.equal(list.body.speedLimitKmh, 40, 'CBSE default');
  assert.deepEqual(list.body.vehicles.map(v => [v.vehicleId, v.registration, v.documents, v.driver, v.revision]),
    [['bus2', 'DL01AB0001', [], null, null], ['bus1', 'DL01AB1234', [], null, null]]);

  const profile = {
    documents: [{ kind: 'puc', number: ' PUC-9 ', expiryDate: '2027-03-01' }, fitness, { kind: 'cctv', number: '' }],
    driver: { name: 'Ram Singh', licenceNumber: 'DL-0420110012345', licenceExpiry: '2030-05-01', policeVerificationDate: '2026-06-01', medicalDate: '2026-07-01' },
    attendant: { name: 'Sita Devi', policeVerificationDate: '2026-06-02' },
  };
  const saved = await disp('PUT', '/v1/compliance/vehicles/bus1', profile);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.vehicle.documents, [fitness, { kind: 'puc', number: 'PUC-9', issueDate: null, expiryDate: '2027-03-01' }],
    'trimmed, empty rows dropped, in a fixed order');
  assert.equal(saved.body.vehicle.attendant.licenceNumber, null);
  assert.equal(saved.body.vehicle.recordedBy, 'disp');
  const first = saved.body.vehicle.revision;

  // Invalid input is refused with a reason.
  for (const bad of [
    { documents: [{ kind: 'tyres', number: 'x' }] },
    { documents: [fitness, fitness] },
    { documents: [{ kind: 'permit', issueDate: '2026-02-01', expiryDate: '2026-01-01' }] },
    { documents: [{ kind: 'permit', expiryDate: '2026-02-30' }] },
    { documents: [], driver: { licenceNumber: 'x' } },
    { documents: [{ kind: 'permit', number: 'x'.repeat(161) }] },
  ]) {
    const r = await disp('PUT', '/v1/compliance/vehicles/bus1', bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.body.error);
  }

  // Scoped to the school and to dispatchers.
  assert.equal((await call('disp2', 's2', 'dispatcher', 'PUT', '/v1/compliance/vehicles/bus1', profile)).status, 404);
  assert.deepEqual((await call('disp2', 's2', 'dispatcher', 'GET', '/v1/compliance')).body.vehicles.map(v => v.vehicleId), ['bus9']);
  assert.equal((await call('crew', 's1', 'crew', 'GET', '/v1/compliance')).status, 403);
  assert.equal((await call('mum', 's1', 'guardian', 'PUT', '/v1/compliance/vehicles/bus1', profile)).status, 403);
  assert.equal((await call('nobody', 's1', 'dispatcher', 'GET', '/v1/compliance')).status, 401);
  assert.equal((await disp('PUT', '/v1/compliance/vehicles/bad id', profile)).status, 404);
  assert.equal((await disp('POST', '/v1/compliance')).status, 405);

  // Clearing adds an empty revision; the earlier one stays.
  const cleared = await disp('DELETE', '/v1/compliance/vehicles/bus1');
  assert.deepEqual([cleared.body.vehicle.documents, cleared.body.vehicle.driver], [[], null]);
  assert.ok(cleared.body.vehicle.revision > first);
  const { rows } = await setup.query("SELECT count(*)::int AS n FROM vehicle_compliance_versions WHERE vehicle_id = 'bus1'");
  assert.equal(rows[0].n, 2);

  // The runtime role cannot rewrite or delete a revision, and a trigger stops the owner too.
  await assert.rejects(pool.query("UPDATE vehicle_compliance_versions SET documents = '[]'"), /permission denied/);
  await assert.rejects(pool.query('DELETE FROM vehicle_compliance_versions'), /permission denied/);
  await assert.rejects(setup.query("UPDATE vehicle_compliance_versions SET documents = '[]'"), /revisions are kept/);

  // Speed limit for the report.
  assert.equal((await disp('PUT', '/v1/compliance/settings', { speedLimitKmh: 0 })).status, 400);
  assert.equal((await disp('PUT', '/v1/compliance/settings', { speedLimitKmh: 50 })).status, 200);
  list = await disp('GET', '/v1/compliance');
  assert.equal(list.body.speedLimitKmh, 50);
  assert.equal((await call('disp2', 's2', 'dispatcher', 'GET', '/v1/compliance')).body.speedLimitKmh, 40);
});
