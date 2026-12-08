import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SPEED_MPS, DWELL_S, haversine, isNear, locate, MAX_SPEED_MPS, recentSpeed, stopEtas } from '../apps/api/src/eta/eta.ts';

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

test('isNear fires on 5 minutes or 1 km, whichever first', () => {
  assert.equal(isNear({ stopId: 'x', distanceM: 3000, etaSeconds: 299, basis: 'route' }), true);
  assert.equal(isNear({ stopId: 'x', distanceM: 999, etaSeconds: 900, basis: 'route' }), true);
  assert.equal(isNear({ stopId: 'x', distanceM: 3000, etaSeconds: 900, basis: 'route' }), false);
});
