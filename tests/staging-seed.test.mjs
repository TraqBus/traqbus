import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureMembers, loadTwoSchoolFixture, mapFixtureSubjects } from '../scripts/seed-staging.mjs';

test('staging Clerk mappings preserve all tenant relationships for each alias', async () => {
  const fixture = await loadTwoSchoolFixture();
  const mapped = mapFixtureSubjects(fixture, { 'guardian-a1': 'user_guardian1', 'crew-a': 'user_crew1' });
  assert.deepEqual(mapped.guardianLinks.filter(link => link.guardianId === 'user_guardian1').map(link => link.schoolId),
    ['school-a', 'school-b']);
  assert(fixtureMembers(mapped).some(member => member.userId === 'user_crew1' && member.role === 'crew'));
  assert(fixtureMembers(fixture).some(member => member.userId === 'crew-a'));
  assert.throws(() => mapFixtureSubjects(fixture, { unknown: 'user_unknown' }), /known fixture aliases/);
  assert.throws(() => mapFixtureSubjects(fixture, { 'crew-a': 'user_same', 'crew-b': 'user_same' }), /different Clerk user ID/);
});
