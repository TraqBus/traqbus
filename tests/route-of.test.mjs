import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeOf } from '../apps/api/src/main.ts';

test('request log routes keep API words and hide every id', () => {
  assert.equal(routeOf('/v1/trips/3f2a/students/kidA'), '/v1/trips/:id/students/:id');
  assert.equal(routeOf('/v1/members/user_2abc/guardian/remove'), '/v1/members/:id/guardian/remove');
  assert.equal(routeOf('/v1/devices/861234567890123/positions'), '/v1/devices/:id/positions');
  assert.equal(routeOf('/v1/trips/repeat'), '/v1/trips/repeat');
  assert.equal(routeOf('/v1/routes/ramesh'), '/v1/routes/:id', 'an id that looks like a word is still hidden');
});
