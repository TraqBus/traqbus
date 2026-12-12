import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ago, toPoints } from '../src/points.ts';

const loc = (timestamp, accuracy = 10, latitude = 26.9, longitude = 75.8) => ({ timestamp, coords: { latitude, longitude, accuracy } });

test('toPoints drops inaccurate, invalid and repeated readings and sorts by time', () => {
  const points = toPoints([loc(3000), loc(1000), loc(2000, 500), loc(4000, null), loc(5000, 10, NaN), loc(900), loc(3000)], 900);
  assert.deepEqual(points.map(p => p.capturedAt), [1000, 3000]);
});

test('toPoints keeps readings older than the last one (device clock jumped back)', () => {
  assert.deepEqual(toPoints([loc(100), loc(200)], 5_000_000).map(p => p.capturedAt), [100, 200]);
});

test('ago formats seconds and minutes', () => {
  assert.equal(ago(null, 0), 'never');
  assert.equal(ago(1000, 6000), '5s ago');
  assert.equal(ago(0, 180_000), '3m ago');
  assert.equal(ago(1000, 6000, 'hi'), '5 सेकंड पहले');
});
