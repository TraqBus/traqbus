import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Trip } from '../apps/api/src/trips/trip.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/two-school-onboarding.json', import.meta.url)));
const [schoolA, schoolB] = fixture.schools;
const [studentA, studentB] = fixture.students;
const dispatcher = { userId: 'dispatch-a', schoolId: schoolA.id, role: 'dispatcher' };
const crew = { userId: 'crew-a', schoolId: schoolA.id, role: 'crew' };
const plan = { id: 'trip-a', schoolId: schoolA.id, crewId: crew.userId, studentIds: [studentA.id] };

function guardian(userId) {
  const link = fixture.guardianLinks.find(link => link.guardianId === userId);
  return { userId, schoolId: link.schoolId, role: 'guardian' };
}

test('only the school dispatcher publishes and assigned crew changes trip state', () => {
  assert.throws(() => Trip.publish({ ...dispatcher, schoolId: schoolB.id }, plan), /denied/);
  const trip = Trip.publish(dispatcher, plan);
  assert.throws(() => trip.start({ ...crew, userId: 'other-crew' }), /denied/);
  assert.throws(() => trip.end(crew), /not started/);
  trip.start(crew);
  trip.start(crew);
  trip.end(crew);
  trip.end(crew);
  assert.throws(() => trip.start(crew), /completed/);
});

test('duplicate school roster numbers do not grant access and links can be revoked independently', () => {
  assert.equal(studentA.schoolStudentNumber, studentB.schoolStudentNumber);
  const trip = Trip.publish(dispatcher, plan);
  trip.start(crew);
  for (const row of fixture.tripReadExpectations) {
    assert.equal(Boolean(trip.viewForGuardian(guardian(row.guardianId), row.studentId, fixture.guardianLinks)), row.allowed);
  }

  const revoked = fixture.revocation;
  const remaining = fixture.guardianLinks.filter(link =>
    link.guardianId !== revoked.guardianId || link.studentId !== revoked.studentId);
  assert.equal(Boolean(trip.viewForGuardian(guardian(revoked.guardianId), revoked.studentId, remaining)),
    revoked.allowedAfterRevocation);
  assert.equal(trip.viewForGuardian(guardian('guardian-a2'), studentA.id, remaining).status, 'active');
});

test('a retry is idempotent, older replay preserves the latest fix, and completed trips stop accepting new fixes', () => {
  const trip = Trip.publish(dispatcher, plan);
  const fix = { sequence: 2, latitude: 26, longitude: 75, capturedAt: 2_000 };
  trip.start(crew);
  assert.equal(trip.recordFix(crew, fix), 'recorded');
  assert.equal(trip.recordFix(crew, fix), 'duplicate');
  assert.throws(() => trip.recordFix(crew, { ...fix, latitude: 27 }), /conflicting/i);
  assert.equal(trip.recordFix(crew, { ...fix, sequence: 1, capturedAt: 1_000 }), 'recorded');

  const parent = guardian('guardian-a1');
  assert.deepEqual(trip.viewForGuardian(parent, studentA.id, fixture.guardianLinks).latest, fix);
  trip.end(crew);
  assert.equal(trip.recordFix(crew, fix), 'duplicate');
  assert.throws(() => trip.recordFix(crew, { ...fix, sequence: 3 }), /not active/);
  assert.deepEqual(trip.viewForGuardian(parent, studentA.id, fixture.guardianLinks),
    { status: 'completed', latest: undefined });
});
