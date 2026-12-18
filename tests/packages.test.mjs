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

test('push token registration uses PUT and DELETE on /v1/push-tokens', async () => {
  const client = createClient({ auth: fixtureAuth });
  let calls = stubFetch(200, { registered: true });
  assert.deepEqual(await client.registerPushToken(session, 'ExponentPushToken[x]', 'android'), { registered: true });
  assert.equal(calls[0].init.method, 'PUT');
  assert.deepEqual(JSON.parse(calls[0].init.body), { token: 'ExponentPushToken[x]', platform: 'android' });
  calls = stubFetch(200, { removed: true });
  await client.removePushToken(session, 'ExponentPushToken[x]');
  assert.equal(calls[0].init.method, 'DELETE');
});

test('memberships reads /v1/me', async () => {
  const calls = stubFetch(200, { memberships: [{ schoolId: 's1', role: 'crew' }] });
  assert.deepEqual(await createClient({ auth: fixtureAuth }).memberships(session), [{ schoolId: 's1', role: 'crew' }]);
  assert.equal(calls[0].url, '/v1/me');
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

import { DurableCapture, memoryFixStore } from '../packages/capture/src/durable.ts';

test('durable capture: sequence assigned before send, in-order drain, survives restart', async () => {
  const store = memoryFixStore();
  let capture = new DurableCapture(store, 'cs1');
  await capture.capture({ latitude: 1, longitude: 1, capturedAt: 1 });
  await capture.capture({ latitude: 2, longitude: 2, capturedAt: 2 });
  const attempts = [];
  let online = false;
  const post = async fix => { attempts.push(JSON.stringify(fix)); if (!online) throw new Error('offline'); };
  assert.equal(await capture.drain(post), 'blocked');
  assert.equal(await capture.pending(), 2);
  // App killed and restarted: a new instance over the same store continues the sequence.
  capture = new DurableCapture(store, 'cs1');
  assert.equal((await capture.capture({ latitude: 3, longitude: 3, capturedAt: 3 })).sequence, 3);
  online = true;
  assert.equal(await capture.drain(post), 'drained');
  assert.deepEqual(attempts.map(a => JSON.parse(a).sequence), [1, 1, 2, 3]);
  assert.equal(attempts[0], attempts[1], 'retry is byte-identical');
  assert.equal(await capture.finalSequence(post), 3);
  assert.equal(await new DurableCapture(store, 'cs2').capture({ latitude: 0, longitude: 0, capturedAt: 0 }).then(f => f.sequence), 1, 'sessions are independent');
});

test('durable capture: concurrent drains never send a fix twice; end refuses while blocked', async () => {
  const capture = new DurableCapture(memoryFixStore(), 'cs');
  for (let i = 1; i <= 3; i++) await capture.capture({ latitude: i, longitude: i, capturedAt: i });
  const sent = [];
  const post = async fix => { await new Promise(r => setTimeout(r, 5)); sent.push(fix.sequence); };
  await Promise.all([capture.drain(post), capture.drain(post), capture.drain(post)]);
  assert.deepEqual(sent, [1, 2, 3]);
  await capture.capture({ latitude: 4, longitude: 4, capturedAt: 4 });
  await assert.rejects(capture.finalSequence(async () => { throw new Error('offline'); }), /waiting to upload/);
});

test('stopLine: ETA wording, local countdown, hedging, delayed and no-stop cases', async () => {
  const { stopLine } = await import('../packages/api-client/src/present.ts');
  const base = { status: 'active', freshness: 'fresh', latest: null, stop: { id: 'p', name: 'Park Gate' } };
  assert.equal(stopLine({ ...base, eta: { etaSeconds: 480, basis: 'route' } }, 0, 0), 'About 8 min to Park Gate');
  assert.equal(stopLine({ ...base, eta: { etaSeconds: 480, basis: 'route' } }, 0, 10_000), 'About 8 min to Park Gate', 'counts down between polls');
  assert.equal(stopLine({ ...base, eta: { etaSeconds: 1620, basis: 'route' } }, 0, 0), 'Roughly 25 min to Park Gate');
  assert.equal(stopLine({ ...base, eta: { etaSeconds: 20, basis: 'direct' } }, 0, 0), 'About 1 min to Park Gate', 'rounds up'); assert.equal(stopLine({ ...base, eta: { etaSeconds: 20, basis: 'direct' } }, 0, 19_000), 'About 1 min to Park Gate'); assert.equal(stopLine({ ...base, eta: { etaSeconds: 10, basis: 'direct' } }, 0, 11_000), 'Arriving at Park Gate');
  assert.equal(stopLine({ ...base, freshness: 'stale', eta: null }, 0, 0), "Your child's stop: Park Gate. ETA paused until the bus location updates.");
  assert.equal(stopLine({ ...base, eta: { etaSeconds: 480, basis: 'route' } }, 0, 25_000), 'Last estimate: about 8 min to Park Gate. It may be out of date.', 'our own polling failing');
  assert.equal(stopLine({ ...base, freshness: 'stale', eta: { etaSeconds: 1500, basis: 'route' } }, 0, 600_000), 'Last estimate: about 25 min to Park Gate. It may be out of date.', 'stale: the last estimate, not counted down');
  assert.equal(stopLine({ ...base, freshness: 'stale', eta: { etaSeconds: 300, basis: 'route' } }, 0, 0, 'hi'), 'आख़िरी अनुमान: Park Gate तक करीब 5 मिनट। यह पुराना हो सकता है।');
  assert.equal(stopLine({ ...base, eta: null }, 0, 0), "Your child's stop: Park Gate");
  assert.equal(stopLine({ ...base, status: 'scheduled', freshness: 'unavailable' }, 0, 0), "Your child's stop: Park Gate");
  assert.equal(stopLine({ ...base, stop: null }, 0, 0), null);
  assert.equal(stopLine({ status: 'active', freshness: 'fresh', latest: null }, 0, 0), null, 'older server without stop');
});

test('route and preference methods hit the right paths', async () => {
  const calls = stubFetch(200, { routes: [], assignments: [], leadMinutes: 10, route: { id: 'r 1' } });
  const c = createClient({ auth: fixtureAuth });
  await c.listRoutes(session);
  await c.putRoute(session, 'r 1', { name: 'A', stops: [], version: 2 });
  await c.assignStudent(session, 'r 1', 'kid', 'park');
  await c.setAlertPreferences(session, 15);
  assert.deepEqual(calls.map(x => x.url), ['/v1/routes', '/v1/routes/r%201', '/v1/routes/r%201/assignments/kid', '/v1/alert-preferences']);
  assert.deepEqual(calls.map(x => x.init.method), ['GET', 'PUT', 'PUT', 'PUT']);
});

test('attendanceLine: boarded, dropped, absent, unmarked', async () => {
  const { attendanceLine } = await import('../packages/api-client/src/present.ts');
  const base = { status: 'active', freshness: 'fresh', latest: null };
  assert.equal(attendanceLine(base), null);
  assert.equal(attendanceLine({ ...base, attendance: null }), null);
  assert.match(attendanceLine({ ...base, attendance: { state: 'boarded', at: Date.now() } }), /^On the bus\. Boarded at .+\.$/);
  assert.match(attendanceLine({ ...base, attendance: { state: 'dropped', at: Date.now() } }), /^Got off the bus at .+\.$/);
  assert.equal(attendanceLine({ ...base, attendance: { state: 'absent', at: 1 } }), 'Marked absent for this trip by the bus crew.');
});

test('i18n: every Hindi key exists, placeholders match, language picked from preferences', async () => {
  const { translator, pickLang } = await import('../packages/i18n/src/index.ts');
  const en = translator('en'), hi = translator('hi');
  // Every catalog file: same keys, same placeholders, no dashes, no empty strings.
  const { readdirSync } = await import('node:fs');
  for (const file of readdirSync(new URL('../packages/i18n/src/', import.meta.url)).filter(f => f.endsWith('.ts'))) {
    const mod = await import(`../packages/i18n/src/${file}`);
    const catalogs = Object.entries(mod).filter(([, v]) => v && typeof v === 'object' && 'en' in v && 'hi' in v);
    assert.ok(catalogs.length, `${file} exports a catalog`);
    for (const [name, c] of catalogs) {
      assert.deepEqual(Object.keys(c.hi).sort(), Object.keys(c.en).sort(), `${file}:${name} keys`);
      const vars = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
      for (const key of Object.keys(c.en)) {
        assert.deepEqual(vars(c.hi[key]), vars(c.en[key]), `placeholders differ for ${file}:${key}`);
        assert.ok(!/[—–]/.test(c.en[key] + c.hi[key]), `no dashes in ${file}:${key}`);
        assert.ok(c.en[key].trim() && c.hi[key].trim(), `empty string in ${file}:${key}`);
      }
    }
  }
  assert.equal(en('stop.about', { n: 8, stop: 'Park Gate' }), 'About 8 min to Park Gate');
  assert.equal(hi('stop.about', { n: 8, stop: 'Park Gate' }), 'Park Gate तक करीब 8 मिनट');
  assert.equal(en('stop.about', { n: 8 }), 'About 8 min to {stop}', 'a missing variable stays visible');
  assert.equal(pickLang(['hi-IN', 'en-US']), 'hi');
  assert.equal(pickLang(['ta-IN', 'en-GB']), 'en');
  assert.equal(pickLang([undefined, 'fr']), 'en');
});

test('present: Hindi lines for stop and attendance', async () => {
  const { stopLine, attendanceLine, leadLabel } = await import('../packages/api-client/src/present.ts');
  const base = { status: 'active', freshness: 'fresh', latest: null, stop: { id: 'p', name: 'Park Gate' }, eta: { etaSeconds: 480, basis: 'route' } };
  assert.equal(stopLine(base, 0, 0, 'hi'), 'Park Gate तक करीब 8 मिनट');
  assert.equal(leadLabel(10, 'hi'), '10 मिनट');
  assert.match(attendanceLine({ ...base, attendance: { state: 'boarded', at: Date.now() } }, 'hi'), /^बस में सवार हैं। सवार होने का समय: .+।$/);
});

test('languageAction: server choice wins, a local choice is uploaded, otherwise ask once', async () => {
  const { languageAction } = await import('../packages/api-client/src/present.ts');
  assert.equal(languageAction('hi', false), 'adopt');
  assert.equal(languageAction('en', true), 'adopt');
  assert.equal(languageAction(null, true), 'upload');
  assert.equal(languageAction(null, false), 'ask');
  assert.equal(languageAction('en', true, true), 'upload', 'a failed save is retried, not overwritten');
  assert.equal(languageAction('en', false, true), 'adopt', 'nothing chosen here to protect');
});

test('push copy in Hindi keeps the stop name and minutes', async () => {
  const { copyFor } = await import('../apps/api/src/notifications/outbox.ts');
  assert.deepEqual(copyFor('bus_near', { stopName: 'Park Gate', etaMinutes: 8 }, 0, 'hi'), { title: 'बस Park Gate से करीब 8 मिनट दूर है', body: 'लाइव देखने के लिए टैप करें।' });
  assert.equal(copyFor('bus_near', {}, 0, 'hi').title, 'बस आपके स्टॉप पहुँचने वाली है');
  assert.equal(copyFor('trip_started', {}, 0, 'hi').title, 'बस चल पड़ी है');
  assert.match(copyFor('student_boarded', { at: Date.UTC(2026, 11, 12, 2, 5) }, 0, 'hi').body, /^समय: 7:35 .+। लाइव देखने के लिए टैप करें।$/);
});

test('tripOver: only a 409 Trip is not active ends capture', async () => {
  const { ApiError, tripOver } = await import('../packages/api-client/src/index.ts');
  assert.equal(tripOver(new ApiError(409, { error: 'Trip is not active' })), true);
  assert.equal(tripOver(new ApiError(409, { error: 'Capture session mismatch' })), false);
  assert.equal(tripOver(new ApiError(500, { error: 'Trip is not active' })), false);
  assert.equal(tripOver(new Error('offline')), false);
});

test('trip exception calls: cancel, delay and reassign post to their paths', async () => {
  const client = createClient({ auth: fixtureAuth });
  let calls = stubFetch(200, { tripId: 't', status: 'cancelled', reason: 'Rain', cancelledAt: 'x' });
  await client.cancelTrip(session, 't/1', 'Rain');
  assert.deepEqual([calls[0].url, calls[0].init.method, JSON.parse(calls[0].init.body)], ['/v1/trips/t%2F1/cancel', 'POST', { reason: 'Rain' }]);
  calls = stubFetch(200, {});
  await client.cancelTrip(session, 't', 'Rain', 'weather');
  assert.deepEqual(JSON.parse(calls[0].init.body), { reason: 'Rain', reasonCode: 'weather' });
  calls = stubFetch(200, {});
  await client.endTripByOffice(session, 't', 'Phone died');
  assert.deepEqual([calls[0].url, JSON.parse(calls[0].init.body)], ['/v1/trips/t/office-end', { reason: 'Phone died' }]);
  calls = stubFetch(200, {});
  await client.reportDelay(session, 't', 15);
  assert.deepEqual(JSON.parse(calls[0].init.body), { minutes: 15 }, 'no empty note');
  calls = stubFetch(200, {});
  await client.reportDelay(session, 't', 15, 'Traffic');
  assert.deepEqual(JSON.parse(calls[0].init.body), { minutes: 15, note: 'Traffic' });
  calls = stubFetch(200, {});
  await client.reassignTrip(session, 't', { vehicleId: null });
  assert.deepEqual([calls[0].url, JSON.parse(calls[0].init.body)], ['/v1/trips/t/reassign', { vehicleId: null }]);
});

test('guardian exception lines: cancelled, running late, nothing otherwise', async () => {
  const { exceptionLines } = await import('../packages/api-client/src/present.ts');
  const base = { freshness: 'unavailable', latest: null };
  assert.equal(exceptionLines({ ...base, status: 'cancelled' }).title, 'Trip cancelled');
  assert.equal(exceptionLines({ ...base, status: 'cancelled' }, 'hi').title, 'यात्रा रद्द');
  assert.match(exceptionLines({ ...base, status: 'cancelled', cancelReason: null }).detail, /^The school has cancelled/, 'no code: the general message');
  assert.equal(exceptionLines({ ...base, status: 'cancelled', cancelReason: 'weather' }).detail, 'Reason: bad weather. Please call the school office if you need help.');
  assert.match(exceptionLines({ ...base, status: 'cancelled', cancelReason: 'other' }).detail, /^The school has cancelled/, 'other: no reason line');
  assert.equal(exceptionLines({ ...base, status: 'cancelled', cancelReason: 'school_closed' }, 'hi').detail, 'कारण: स्कूल बंद। मदद के लिए स्कूल ऑफ़िस को फ़ोन करें।');
  const late = { ...base, status: 'active', delay: { minutes: 20, reportedAt: '2026-12-15T02:30:00Z' } };
  assert.equal(exceptionLines(late).title, 'Running about 20 min late');
  assert.match(exceptionLines(late).detail, /^Reported at /);
  assert.equal(exceptionLines({ ...late, status: 'completed' }), null);
  assert.equal(exceptionLines({ ...base, status: 'scheduled', delay: null }), null);
});
