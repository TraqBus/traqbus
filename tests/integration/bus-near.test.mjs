import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { evaluateTrips } from '../../apps/api/src/eta/evaluator.ts';
import { dispatchDue } from '../../apps/api/src/notifications/outbox.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

// A route due north: gate (0 m), park (1 km), lake (2 km). 0.009 degrees of latitude ~ 1 km.
const LAT = 12.97, LNG = 77.59, KM = 0.009;
const at = m => ({ lat: LAT + (m / 1000) * KM, lng: LNG });

test('bus-near: evaluator alerts only the approached stop, once, to that stop only; snapshot shows the ETA', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','gPark','guardian'), ('s1','gLake','guardian');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kidPark','1'), ('s1','kidLake','2');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','kidPark','gPark'), ('s1','kidLake','gLake');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('tok-park','gPark','android'), ('tok-lake','gLake','android');
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r1','Morning');
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude) VALUES
      ('s1','r1','gate',0,'Gate',${at(0).lat},${LNG}), ('s1','r1','park',1,'Park',${at(1000).lat},${LNG}), ('s1','r1','lake',2,'Lake',${at(2000).lat},${LNG});
    INSERT INTO student_stops (school_id, route_id, student_id, stop_id) VALUES ('s1','r1','kidPark','park'), ('s1','r1','kidLake','lake')`);

  const trips = postgresTrips(pool);
  const disp = { userId: 'disp', schoolId: 's1', role: 'dispatcher' };
  const crew = { userId: 'crew', schoolId: 's1', role: 'crew' };
  const tripId = randomUUID();
  await trips.publish(disp, tripId, 'crew', ['kidPark', 'kidLake'], '2026-12-10', { locationSource: 'phone', vehicleId: null, routeId: 'r1' });
  await trips.transition(crew, tripId, { action: 'start' });

  let seq = 0;
  const now = Date.now();
  const fix = async (m, msAgo, receivedSecondsAgo = 0) => {
    const p = at(m);
    await setup.query(
      `INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at, received_at)
       VALUES ('s1', $1, $2, $3, $4, $5, now() - make_interval(secs => $6))`,
      [tripId, ++seq, p.lat, p.lng, now - msAgo, receivedSecondsAgo]);
  };
  const outbox = async () => (await setup.query("SELECT dedupe_key FROM notification_outbox WHERE kind = 'bus_near' ORDER BY id")).rows.map(r => r.dedupe_key);
  const snapshot = student => trips.guardianSnapshot({ userId: student === 'kidPark' ? 'gPark' : 'gLake', schoolId: 's1', role: 'guardian' }, tripId, student);

  // An offline backlog flushed late: received just now, captured 10 minutes ago, closing on
  // the park. It is history, not a bus about to arrive, so no alert.
  await fix(100, 620_000); await fix(300, 610_000); await fix(500, 600_000);
  assert.deepEqual(await evaluateTrips(pool), { trips: 1, alerts: 0, skipped: 0, failed: 0 }, 'no alert from a late-flushed backlog');

  // Stale positions (received 2 minutes ago) produce no alert even though the bus is at the park.
  await fix(100, 140_000, 120); await fix(300, 130_000, 120); await fix(500, 120_000, 120);
  assert.deepEqual(await evaluateTrips(pool), { trips: 1, alerts: 0, skipped: 0, failed: 0 }, 'no alert from a stale position');
  assert.equal((await snapshot('kidPark')).eta?.basis, 'route', 'while stale the last estimate is kept (ADR 0015), the apps label it');

  // The lake guardian wants a 5 minute heads-up; the park guardian keeps the 10 minute default.
  await setup.query("INSERT INTO guardian_alert_preferences (school_id, guardian_id, lead_minutes) VALUES ('s1','gLake',5)");

  // Fresh fixes closing on the park (500 m out, about 10 m/s): ETA under 5 min and geofence.
  await fix(550, 20_000); await fix(600, 10_000); await fix(700, 0);
  assert.deepEqual(await evaluateTrips(pool), { trips: 1, alerts: 1, skipped: 0, failed: 0 });
  assert.deepEqual(await outbox(), [`bus_near:${tripId}:park:gPark:lead`], 'park within 10 min; the lake is about 7 min away, past its guardian 5 min choice');
  assert.deepEqual(await evaluateTrips(pool), { trips: 1, alerts: 0, skipped: 1, failed: 0 }, 'no new position: skipped');
  await fix(720, -5_000);
  assert.deepEqual(await evaluateTrips(pool), { trips: 1, alerts: 0, skipped: 0, failed: 0 }, 'new position, alert deduped');

  // Guardian view: the child's stop and a fresh ETA; the other child sees their own stop.
  const park = await snapshot('kidPark');
  assert.deepEqual(park.stop, { id: 'park', name: 'Park' });
  assert.equal(park.eta.basis, 'route');
  assert.ok(park.eta.etaSeconds > 0 && park.eta.etaSeconds < 120, 'about 300 m at road factor: ' + park.eta.etaSeconds);
  assert.deepEqual((await snapshot('kidLake')).stop, { id: 'lake', name: 'Lake' });

  // Delivery: only the park guardian's device, with the stop id and no location.
  const sent = [];
  const notifier = { async send(messages) { sent.push(...messages); return messages.map(() => ({ ok: true })); } };
  await dispatchDue(pool, notifier);
  assert.deepEqual(sent.filter(m => m.data.kind === 'trip_started').map(m => m.to).sort(), ['tok-lake', 'tok-park'], 'trip start goes to both');
  const near = sent.filter(m => m.data.kind === 'bus_near');
  assert.deepEqual(near.map(m => m.to), ['tok-park'], 'bus near goes to the park guardian only');
  assert.match(near[0].title, /^Bus is about \d+ min from Park$/, 'names the stop and the ETA');
  assert.equal(near[0].body, 'Tap to follow live.');
  const { etaMinutes, ...rest } = near[0].data;
  assert.deepEqual(rest, { kind: 'bus_near', schoolId: 's1', tripId, studentIds: ['kidPark'], stopId: 'park', stopName: 'Park', phase: 'lead' });
  assert.ok(etaMinutes >= 1 && etaMinutes <= 2, 'about 90 s: ' + etaMinutes);
  assert.ok(!JSON.stringify(near[0]).includes(String(LAT).slice(0, 5)), 'no coordinates in the push');

  // A preference change mid-trip neither repeats nor drops the alert already decided.
  await setup.query("INSERT INTO guardian_alert_preferences (school_id, guardian_id, lead_minutes) VALUES ('s1','gPark',5)");
  await fix(760, -8_000);
  await evaluateTrips(pool);
  assert.deepEqual(await outbox(), [`bus_near:${tripId}:park:gPark:lead`], 'no second alert after switching 10 to 5');

  // A guardian who turned alerts off gets none: the lake guardian switches off, the bus reaches the lake.
  await setup.query("UPDATE guardian_alert_preferences SET lead_minutes = 0 WHERE guardian_id = 'gLake'");
  await fix(1700, -10_000); await fix(1800, -20_000); await fix(1900, -30_000);
  await evaluateTrips(pool);
  assert.deepEqual(await outbox(), [`bus_near:${tripId}:park:gPark:lead`], 'no lake alert with alerts off');

  // A stop with no riders on this trip never alerts: unassign the lake child, back on the default.
  await setup.query("DELETE FROM student_stops WHERE student_id = 'kidLake'; UPDATE guardian_alert_preferences SET lead_minutes = NULL WHERE guardian_id = 'gLake'");
  await fix(1950, -40_000);
  await evaluateTrips(pool);
  assert.deepEqual(await outbox(), [`bus_near:${tripId}:park:gPark:lead`], 'no lake alert without riders');

  // Another instance holding the lock skips the tick instead of double-evaluating.
  const other = await pool.connect();
  await other.query('SELECT pg_advisory_lock(7340010)');
  assert.deepEqual(await evaluateTrips(pool), { trips: 0, alerts: 0, skipped: 0, failed: 0 });
  await other.query('SELECT pg_advisory_unlock(7340010)');
  other.release();

  // A failing trip is isolated: the others are still evaluated and the failure is reported.
  const poison = randomUUID();
  await trips.publish(disp, poison, 'crew', ['kidPark'], '2026-12-11', { locationSource: 'phone', vehicleId: null, routeId: 'r1' });
  await trips.transition(crew, poison, { action: 'start' });
  await setup.query('INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at) VALUES (\'s1\', $1, 1, $2, $3, $4)', [poison, LAT, LNG, now]);
  await setup.query(`CREATE FUNCTION fail_poison() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.trip_id = '${poison}' THEN RAISE EXCEPTION 'poison'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER poison BEFORE INSERT OR UPDATE ON trip_progress FOR EACH ROW EXECUTE FUNCTION fail_poison()`);
  await fix(1950, -40_000);
  const errors = [];
  const isolated = await evaluateTrips(pool, error => errors.push(String(error)));
  assert.equal(isolated.failed, 1);
  assert.equal(isolated.trips, 2, 'both trips attempted');
  assert.match(errors[0], /poison/);
  const { rows: [progress] } = await setup.query('SELECT last_sample_ms FROM trip_progress WHERE trip_id = $1', [tripId]);
  assert.equal(Number(progress.last_sample_ms), now + 40_000, 'the healthy trip was still evaluated');
});

test('bus-near: late alerts expire after 3 minutes instead of sending', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','g','guardian');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kid','1');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','kid','g');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('tok','g','ios');
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r1','Morning');
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude) VALUES ('s1','r1','park',0,'Park',${LAT},${LNG});
    INSERT INTO student_stops (school_id, route_id, student_id, stop_id) VALUES ('s1','r1','kid','park')`);
  const trips = postgresTrips(pool);
  const tripId = randomUUID();
  await trips.publish({ userId: 'disp', schoolId: 's1', role: 'dispatcher' }, tripId, 'crew', ['kid'], '2026-12-10', { locationSource: 'phone', vehicleId: null, routeId: 'r1' });
  await setup.query(`INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key, payload, created_at)
    VALUES ('s1', $1, 'bus_near', 'bus_near:x:park', '{"stopId":"park","guardianId":"g","phase":"lead","etaMinutes":4}', now() - interval '4 minutes')`, [tripId]);
  const sent = [];
  const result = await dispatchDue(pool, { async send(m) { sent.push(...m); return m.map(() => ({ ok: true })); } });
  assert.equal(result.expired, 1);
  assert.deepEqual(sent, []);
});

test('alert preferences: guardians choose 5 to 30 minutes, default 10; other roles refused', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','g','guardian'), ('s1','crew','crew')`);
  const { alertPreferencesHttp } = await import('../../apps/api/src/notifications/preferences.ts');
  const { fixtureAuthenticate } = await import('../../apps/api/src/auth.ts');
  const handler = alertPreferencesHttp(pool, fixtureAuthenticate(pool), error => { throw error; });
  const call = async (user, role, method, body) => {
    const res = await handler(new Request('http://x/v1/alert-preferences', {
      method, body: body && JSON.stringify(body), headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role } }));
    return { status: res.status, body: await res.json() };
  };
  assert.deepEqual((await call('g', 'guardian', 'GET')).body, { leadMinutes: 10, options: [0, 5, 10, 15, 20, 30], default: 10, language: null });
  assert.equal((await call('g', 'guardian', 'PUT', { leadMinutes: 15 })).status, 200);
  assert.equal((await call('g', 'guardian', 'GET')).body.leadMinutes, 15);
  assert.equal((await call('g', 'guardian', 'PUT', { leadMinutes: 7 })).status, 400, 'only listed options');
  // Language (#117): saved on its own without touching the lead time, and the other way round.
  assert.equal((await call('g', 'guardian', 'PUT', { language: 'hi' })).body.leadMinutes, 15);
  assert.equal((await call('g', 'guardian', 'PUT', { leadMinutes: 20 })).body.language, 'hi');
  assert.deepEqual((await call('g', 'guardian', 'GET')).body, { leadMinutes: 20, options: [0, 5, 10, 15, 20, 30], default: 10, language: 'hi' });
  assert.equal((await call('g', 'guardian', 'PUT', { language: 'fr' })).status, 400);
  assert.equal((await call('g', 'guardian', 'PUT', {})).status, 400, 'nothing to save');
  // A guardian who only ever chose a language still gets the default lead time.
  await setup.query("INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','g2','guardian')");
  assert.deepEqual((await call('g2', 'guardian', 'PUT', { language: 'en' })).body, { leadMinutes: 10, options: [0, 5, 10, 15, 20, 30], default: 10, language: 'en' });
  assert.equal((await call('crew', 'crew', 'GET')).status, 403);
});

test('long leads get one follow-up near the stop, unless both came due together', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','far','guardian'), ('s1','late','guardian'), ('s1','fresh','guardian');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','k1','1'), ('s1','k2','2'), ('s1','k3','3');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','k1','far'), ('s1','k2','late');
    INSERT INTO guardian_alert_preferences (school_id, guardian_id, lead_minutes) VALUES ('s1','far',30), ('s1','late',20), ('s1','fresh',15);
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r1','Morning');
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude) VALUES
      ('s1','r1','a',0,'A',${at(0).lat},${LNG}), ('s1','r1','b',1,'B',${at(6000).lat},${LNG});
    INSERT INTO student_stops (school_id, route_id, student_id, stop_id) VALUES ('s1','r1','k1','b'), ('s1','r1','k2','b'), ('s1','r1','k3','b')`);
  const trips = postgresTrips(pool);
  const tripId = randomUUID();
  await trips.publish({ userId: 'disp', schoolId: 's1', role: 'dispatcher' }, tripId, 'crew', ['k1', 'k2', 'k3'], '2026-12-10', { locationSource: 'phone', vehicleId: null, routeId: 'r1' });
  await trips.transition({ userId: 'crew', schoolId: 's1', role: 'crew' }, tripId, { action: 'start' });
  let seq = 0;
  const now = Date.now();
  const fix = (m, msAgo) => setup.query(
    `INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at) VALUES ('s1', $1, $2, $3, $4, $5)`,
    [tripId, ++seq, at(m).lat, LNG, now - msAgo]);
  const keys = async () => (await setup.query("SELECT dedupe_key, payload ->> 'suppressed' AS s FROM notification_outbox WHERE kind = 'bus_near' ORDER BY dedupe_key")).rows
    .map(r => r.dedupe_key.split(':').slice(3).join(':') + (r.s === 'true' ? ' (covered)' : ''));

  // 3 km out at about 4 m/s: roughly 16 min, inside both 20 and 30 minute leads.
  await fix(2600, 200_000); await fix(2800, 150_000); await fix(3000, 100_000);
  await evaluateTrips(pool);
  assert.deepEqual(await keys(), ['far:lead', 'late:lead']);
  // The lead alerts went out 3 minutes ago; the bus is now within 5 minutes: one follow-up each.
  await setup.query("UPDATE notification_outbox SET created_at = now() - interval '3 minutes'");
  // A guardian linked only now, with the bus already close: their lead alert is sent and the
  // coincident follow-up is recorded as covered, so they get one push, not two.
  await setup.query("INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','k3','fresh')");
  await fix(5200, 20_000); await fix(5300, 10_000); await fix(5400, 0);
  await evaluateTrips(pool);
  assert.deepEqual(await keys(), ['far:final', 'far:lead', 'fresh:final (covered)', 'fresh:lead', 'late:final', 'late:lead']);
});

test('push copy: hedges long estimates, ages minutes at send time, "almost at" without an ETA', async () => {
  const { copyFor } = await import('../../apps/api/src/notifications/outbox.ts');
  assert.deepEqual(copyFor('bus_near', { stopName: 'Park', etaMinutes: 8 }), { title: 'Bus is about 8 min from Park', body: 'Tap to follow live.' });
  assert.deepEqual(copyFor('bus_near', { stopName: 'Park', etaMinutes: 8 }, 125_000), { title: 'Bus is about 6 min from Park', body: 'Tap to follow live.' }, 'two minutes late');
  assert.deepEqual(copyFor('bus_near', { stopName: 'Park', etaMinutes: 27 }), { title: 'Bus is roughly 25 min from Park', body: 'We will alert you again when it is close.' });
  assert.deepEqual(copyFor('bus_near', { stopName: 'Park' }), { title: 'Bus is almost at Park', body: 'Tap to follow live.' });
  assert.deepEqual(copyFor('bus_near', { stopName: 'Park', etaMinutes: 1 }, 90_000), { title: 'Bus is almost at Park', body: 'Tap to follow live.' });
});

test('push language: each guardian gets the alert in their chosen language, read at send time', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','gHi','guardian'), ('s1','gEn','guardian');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','k1','1'), ('s1','k2','2');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','k1','gHi'), ('s1','k2','gEn');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('tok-hi','gHi','android'), ('tok-en','gEn','android')`);
  const trips = postgresTrips(pool);
  const tripId = randomUUID();
  await trips.publish({ userId: 'disp', schoolId: 's1', role: 'dispatcher' }, tripId, 'crew', ['k1', 'k2'], '2026-12-10', { locationSource: 'phone', vehicleId: null, routeId: null });
  await trips.transition({ userId: 'crew', schoolId: 's1', role: 'crew' }, tripId, { action: 'start' });
  // Chosen after the event was queued: still applies, because the language is read when sending.
  await setup.query("INSERT INTO guardian_alert_preferences (school_id, guardian_id, language) VALUES ('s1','gHi','hi')");
  const sent = [];
  await dispatchDue(pool, { async send(m) { sent.push(...m); return m.map(() => ({ ok: true })); } });
  const byToken = Object.fromEntries(sent.map(m => [m.to, m.title]));
  assert.deepEqual(byToken, { 'tok-hi': 'बस चल पड़ी है', 'tok-en': 'Bus has started' });
});
