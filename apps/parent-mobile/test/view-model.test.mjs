import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ageText, pickTrip, pollInterval, routeFromNotification } from '../src/view-model.ts';

const trip = (tripId, status, studentIds = ['s1']) => ({ tripId, status, studentIds });

test('pickTrip prefers active, then scheduled, then the latest completed, for that child only', () => {
  assert.equal(pickTrip([trip('a', 'completed'), trip('b', 'scheduled'), trip('c', 'active')], 's1').tripId, 'c');
  assert.equal(pickTrip([trip('a', 'completed'), trip('b', 'scheduled')], 's1').tripId, 'b');
  assert.equal(pickTrip([trip('a', 'completed'), trip('z', 'completed')], 's1').tripId, 'z');
  assert.equal(pickTrip([trip('c', 'active', ['s2'])], 's1'), null);
});

test('ageText adds time since fetch to the server receive age and hides when completed', () => {
  const snap = { status: 'active', freshness: 'fresh', latest: { latitude: 1, longitude: 1, capturedAt: 0, receiveAgeMs: 4000, source: 'phone' } };
  assert.equal(ageText(snap, 1000, 4000), 'Last updated 7s ago');
  assert.equal(ageText(snap, 0, 120_000), 'Last updated 2 min ago');
  assert.equal(ageText({ ...snap, freshness: 'completed' }, 0, 0), null);
  assert.equal(ageText({ ...snap, latest: null }, 0, 0), null);
});

test('pollInterval stops after completion', () => {
  assert.equal(pollInterval({ status: 'active' }), 5000);
  assert.equal(pollInterval({ status: 'scheduled' }), 30_000);
  assert.equal(pollInterval({ status: 'completed' }), 0);
});

test('routeFromNotification accepts only well-formed trip payloads', () => {
  assert.deepEqual(routeFromNotification({ tripId: 't', studentIds: ['s1', 's2'] }), { tripId: 't', studentId: 's1' });
  assert.equal(routeFromNotification({ tripId: 't', studentIds: [] }), null);
  assert.equal(routeFromNotification('x'), null);
});

import { effectiveFreshness } from '../src/view-model.ts';
test('a fresh answer we could not refresh for 20 s is shown as stale', () => {
  const snap = { status: 'active', freshness: 'fresh', latest: null };
  assert.equal(effectiveFreshness(snap, 0, 10_000), 'fresh');
  assert.equal(effectiveFreshness(snap, 0, 21_000), 'stale');
  assert.equal(effectiveFreshness({ ...snap, freshness: 'completed' }, 0, 99_000), 'completed');
});

test('ageText in Hindi', () => {
  const snap = { status: 'active', freshness: 'fresh', latest: { latitude: 1, longitude: 1, capturedAt: 0, receiveAgeMs: 4000, source: 'phone' } };
  assert.equal(ageText(snap, 1000, 4000, 'hi'), 'आख़िरी अपडेट 7 सेकंड पहले');
});

test('a cancelled trip is not polled and is still picked when it is the only one', () => {
  const cancelled = { status: 'cancelled', freshness: 'unavailable', latest: null, delay: null };
  assert.equal(pollInterval(cancelled), 0);
  assert.equal(pickTrip([{ tripId: 'c', status: 'cancelled', studentIds: ['s'] }], 's').tripId, 'c');
  assert.equal(pickTrip([{ tripId: 'c', status: 'cancelled', studentIds: ['s'] }, { tripId: 'n', status: 'scheduled', studentIds: ['s'] }], 's').tripId, 'n');
});
