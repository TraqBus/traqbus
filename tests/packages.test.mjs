import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ApiError, createClient } from '../packages/api-client/src/index.ts';
import { bearerAuth } from '../packages/api-client/src/bearer.ts';
import { fixtureAuth } from '../packages/api-client/src/fixture.ts';
import { Capture } from '../packages/capture/src/index.ts';

const session = { school: 's1', user: 'u1', role: 'crew' };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
function stubFetch(status, body) {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); };
  return calls;
}

test('bearer adapter attaches token, school and role; sends nothing without a token', async () => {
  assert.deepEqual(await bearerAuth(async () => 'jwt').headers(session),
    { authorization: 'Bearer jwt', 'traqbus-school': 's1', 'traqbus-role': 'crew' });
  await assert.rejects(bearerAuth(async () => null).headers(session), error => error instanceof ApiError && error.status === 401);
});

test('fixture adapter maps the session to dev headers', async () => {
  assert.deepEqual(await fixtureAuth.headers(session), { 'x-test-user': 'u1', 'x-test-school': 's1', 'x-test-role': 'crew' });
});

test('client builds URLs, sets content-type only with a body, and throws ApiError on failure', async () => {
  const client = createClient({ baseUrl: 'https://api', auth: bearerAuth(async () => 't') });
  let calls = stubFetch(200, { trips: [] });
  assert.deepEqual(await client.listTrips(session, '2026-12-10'), []);
  assert.equal(calls[0].url, 'https://api/v1/trips?serviceDate=2026-12-10');
  assert.equal(calls[0].init.headers['content-type'], undefined);
  calls = stubFetch(200, { outcome: 'recorded' });
  await client.recordFix(session, 'trip/1', 'cs', { sequence: 1, latitude: 1, longitude: 2, capturedAt: 3 });
  assert.equal(calls[0].url, 'https://api/v1/trips/trip%2F1/fixes');
  assert.equal(calls[0].init.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body), { captureSession: 'cs', sequence: 1, latitude: 1, longitude: 2, capturedAt: 3 });
  stubFetch(409, { error: 'Trip already completed' });
  await assert.rejects(client.startTrip(session, 't'),
    error => error instanceof ApiError && error.status === 409 && error.body.error === 'Trip already completed');
});

test('publishTrip reports status instead of throwing', async () => {
  const client = createClient({ auth: fixtureAuth });
  stubFetch(422, { error: 'Vehicle is unavailable' });
  assert.deepEqual(await client.publishTrip(session, { tripId: 't', serviceDate: '2026-12-10', crewId: 'c', studentIds: ['s'] }),
    { status: 422, body: { error: 'Vehicle is unavailable' } });
});

test('capture latches a failed fix and resends it byte-identical', async () => {
  const sent = [];
  let fail = true;
  const capture = new Capture(async fix => { if (fail) { fail = false; throw new Error('net'); } sent.push(fix); });
  await assert.rejects(capture.offer({ latitude: 1, longitude: 1, capturedAt: 1 }));
  assert.equal(await capture.offer({ latitude: 9, longitude: 9, capturedAt: 9 }), 'sent');
  assert.deepEqual(sent, [{ sequence: 1, latitude: 1, longitude: 1, capturedAt: 1 }]);
});
