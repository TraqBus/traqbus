import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, approaching, DEFAULT_SPEED_MPS, DWELL_S, haversine, locate, MAX_SPEED_MPS, alertCandidates, isDue, recentSpeed, stopEtas, tripAlerts } from '../apps/api/src/eta/eta.ts';

// A straight route due north in Bengaluru: 0.009 degrees of latitude is about 1001 m.
const LAT = 12.97, LNG = 77.59, KM = 0.009;
const east = m => (m / 1000) * KM / Math.cos((LAT * Math.PI) / 180);
const stops = [0, 1, 2].map(i => ({ id: 's' + i, lat: LAT + i * KM, lng: LNG }));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('haversine is metre-accurate at segment scale', () => {
  near(haversine(stops[0], stops[1]), 1000.8, 1, '1 km');
});

test('locate projects onto the path and reports the offset', () => {
  const p = locate(stops, { lat: LAT + KM / 2, lng: LNG + east(50) });
  assert.equal(p.onRoute, true);
  near(p.along, 500, 2, 'along');
  near(p.offset, 50, 1, 'offset');
  assert.equal(locate(stops, { lat: LAT + KM / 2, lng: LNG + east(1000) }).onRoute, false, '1 km off the path');
});

test('locate does not snap backwards onto an earlier leg of a loop', () => {
  // Out north 1 km, then back south 500 m, 100 m to the east.
  const loop = [
    { id: 'a', lat: LAT, lng: LNG },
    { id: 'b', lat: LAT + KM, lng: LNG },
    { id: 'c', lat: LAT + KM / 2, lng: LNG + east(100) },
  ];
  const position = { lat: LAT + KM / 2, lng: LNG + east(45) };
  assert.ok(locate(loop, position).along < 1000, 'without history the outbound leg wins (nearer)');
  assert.ok(locate(loop, position, 1400).along > 1000, 'with progress on the return leg it stays there');
});

test('recentSpeed uses the last 3 minutes, clamped, with a default for short history', () => {
  const at = t => ({ lat: LAT + (t / 60) * (KM / 2), lng: LNG, at: 1_000_000 + t * 1000 });
  near(recentSpeed([at(0), at(60)]), 500.4 / 60, 0.05, '500 m per minute');
  assert.equal(recentSpeed([at(0), at(10)]), DEFAULT_SPEED_MPS, 'under 30 s of history');
  assert.equal(recentSpeed([{ lat: LAT, lng: LNG, at: 0 }, { lat: LAT + 10 * KM, lng: LNG, at: 60_000 }]), MAX_SPEED_MPS, 'GPS jump is clamped');
});

test('stopEtas on the path: reached stops drop out, dwell is added per intermediate stop', () => {
  const { etas, along } = stopEtas(stops, { lat: LAT + KM / 2, lng: LNG }, 10);
  assert.deepEqual(etas.map(e => e.stopId), ['s1', 's2']);
  near(etas[0].distanceM, 500 * 1.3, 3, 's1 distance');
  near(etas[0].etaSeconds, 65, 0.5, 's1 eta');
  near(etas[1].etaSeconds, (1501 * 1.3) / 10 + DWELL_S, 0.5, 's2 eta');
  assert.ok(etas.every(e => e.basis === 'route'));
  near(along, 500, 2, 'progress returned for the next call');
});

test('stopEtas off the path measures directly to the next stop', () => {
  const { etas } = stopEtas(stops, { lat: LAT - 2 * KM, lng: LNG }, 10);
  assert.equal(etas[0].stopId, 's0');
  assert.equal(etas[0].basis, 'direct');
  near(etas[0].distanceM, 2001.6 * 1.3, 3, 'depot to first stop');
});

test('a stop once reached stays reached when the bus leaves the path', () => {
  const { etas } = stopEtas(stops, { lat: LAT + 1.5 * KM, lng: LNG + east(800) }, 10, 1100);
  assert.deepEqual(etas.map(e => e.stopId), ['s2']);
});

const north = (m, at) => ({ lat: LAT + (m / 1000) * KM, lng: LNG, at });

test('geofence: closing in within 800 m fires; parked jitter and a passed stop do not', () => {
  const s1 = stops[1]; // 1000 m north of s0
assert.equal(approaching(s1, [north(0, 0), north(100, 10_000), north(300, 20_000)]), true, '700 m out and closing twice');
  assert.equal(approaching(s1, [north(0, 0), north(50, 10_000), north(150, 20_000)]), false, 'closing but 850 m out');
  assert.equal(approaching(s1, [north(600, 0), north(615, 10_000), north(600, 20_000)]), false, 'parked: one jitter step closer is not enough');
  assert.equal(approaching(s1, [north(1100, 0), north(1200, 10_000), north(1300, 20_000)]), false, 'already passed, moving away');
  assert.equal(approaching(s1, [north(400, 0), north(500, 10_000)]), false, 'two fixes are not a trend');
});

test('alertCandidates: ETA within 30 min, or the geofence even when snapping went wrong', () => {
  const etas = [{ stopId: 's1', distanceM: 2000, etaSeconds: 299, basis: 'route' }, { stopId: 's2', distanceM: 4000, etaSeconds: 1900, basis: 'route' }];
  const T = 20_000;
  assert.deepEqual(alertCandidates(stops, [north(-3000, 0), north(-2900, T)], etas, T + 5000),
    [{ stopId: 's1', etaSeconds: 299, approaching: false }], 'by ETA; s2 is beyond the longest lead');
  // Progress wrongly claims every stop reached (no ETAs), but the bus is driving up to s2.
  const driving = [north(1300, 0), north(1400, 10_000), north(1500, T)];
  assert.deepEqual(alertCandidates(stops, driving, [], T + 5000), [{ stopId: 's2', etaSeconds: null, approaching: true }], 'by geofence');
  assert.deepEqual(alertCandidates(stops, driving, etas, T + 31_000), [], 'stale location never alerts');
  assert.deepEqual(alertCandidates(stops, [], etas, T), [], 'no samples never alerts');
});

test('isDue honours each guardian lead time; the geofence makes every lead due', () => {
  const c = { stopId: 's1', etaSeconds: 12 * 60, approaching: false };
  assert.equal(isDue(c, 15), true);
  assert.equal(isDue(c, 10), false);
  assert.equal(isDue({ ...c, approaching: true }, 5), true);
  assert.equal(isDue({ stopId: 's1', etaSeconds: null, approaching: false }, 30), false);
});

test('advance caps a forward jump to plausible travel and never goes backwards', () => {
  assert.equal(advance(undefined, 400, 0), 400, 'first progress is taken');
  assert.equal(advance(1000, 900, 10_000), 1000, 'never backwards');
  assert.equal(advance(1000, 1100, 10_000), 1100, 'plausible step accepted');
  const capped = advance(1000, 5000, 10_000);
  assert.ok(capped < 1000 + MAX_SPEED_MPS * 10 + 301 && capped > 1000, 'a 4 km jump in 10 s is capped');
  assert.equal(advance(800, undefined, 10_000), 800, 'off the path keeps prior progress');
});

test('stopEtas applies the cap: a bad forward snap does not mark stops reached', () => {
  // Previous progress 100 m; 10 s later the fix snaps 1.9 km ahead (parallel road).
  const { etas, along } = stopEtas(stops, { lat: LAT + 1.9 * KM, lng: LNG }, 10, 100, 10_000);
  assert.ok(along < 100 + MAX_SPEED_MPS * 10 + 301, 'progress capped');
  assert.deepEqual(etas.map(e => e.stopId), ['s1', 's2'], 's1 is still pending');
});

test('office alerts: long stop, overspeed and off route, and quiet on a normal run', () => {
  const route = [{ id: 'a', lat: 28.47, lng: 77.03 }, { id: 'b', lat: 28.57, lng: 77.03 }];
  // One reading every 10 s, newest last. 0.001 degrees of latitude is about 111 m, so 40 km/h in 10 s.
  const run = (count, at) => Array.from({ length: count }, (_, i) => ({ ...at(i), at: 1_000_000 + i * 10_000 }));
  const kinds = (samples, joined = true) => tripAlerts(route, samples, joined, 60).map(a => a.kind);
  const along = step => run(20, i => ({ lat: 28.48 + i * step, lng: 77.03 }));
  assert.deepEqual(kinds(along(0.001)), []);
  assert.deepEqual(kinds(along(0.002)), ['overspeed']); // 80 km/h
  const still = (count, latitude) => run(count, () => ({ lat: latitude, lng: 77.03 }));
  assert.deepEqual(kinds(still(62, 28.5)), ['long_stop']);
  assert.deepEqual(kinds(still(55, 28.5)), []); // nine minutes
  assert.deepEqual(kinds(still(62, 28.57)), []); // waiting at the last stop
  const far = run(20, i => ({ lat: 28.48 + i * 0.001, lng: 77.05 })); // about 2 km to the side
  assert.deepEqual(kinds(far), ['off_route']);
  assert.deepEqual(kinds(far, false), []); // has not reached its route yet
  // One wild reading is not speeding.
  const jump = along(0.001); jump[19].lat += 0.02;
  assert.deepEqual(kinds(jump), []);
});
