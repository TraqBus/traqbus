import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { attendanceHttp, attendanceStore } from '../../apps/api/src/trips/attendance.ts';
import { copyFor, dispatchDue } from '../../apps/api/src/notifications/outbox.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

test('attendance: crew marks, guardians told once per change, offline retries dedupe', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','crew2','crew'), ('s1','gA','guardian'), ('s1','gB','guardian');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kidA','2'), ('s1','kidB','1'), ('s1','kidC','3');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','kidA','gA'), ('s1','kidB','gB');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('tok-a','gA','android'), ('tok-b','gB','android')`);
  const trips = postgresTrips(pool);
  const store = attendanceStore(pool);
  const disp = { userId: 'disp', schoolId: 's1', role: 'dispatcher' };
  const crew = { userId: 'crew', schoolId: 's1', role: 'crew' };
  const other = { userId: 'crew2', schoolId: 's1', role: 'crew' };
  const guardian = { userId: 'gA', schoolId: 's1', role: 'guardian' };
  const tripId = randomUUID();
  await trips.publish(disp, tripId, 'crew', ['kidA', 'kidB'], new Date().toISOString().slice(0, 10));
  const now = Date.now() - 600_000; // taps in the recent past (future tap times are capped)

  await assert.rejects(store.mark(crew, tripId, 'kidA', 'boarded', now, randomUUID(), 'manual'), /Start the trip/);
  assert.deepEqual(await store.mark(crew, tripId, 'kidB', 'absent', now, randomUUID(), 'manual'), { state: 'absent', at: now }, 'absent can be marked before start');
  await trips.transition(crew, tripId, { action: 'start' });

  const tap = randomUUID();
  assert.deepEqual(await store.mark(crew, tripId, 'kidA', 'boarded', now, tap, 'qr'), { state: 'boarded', at: now });
  await store.mark(crew, tripId, 'kidA', 'boarded', now, tap, 'qr'); // offline retry of the same tap
  await store.mark(crew, tripId, 'kidA', 'boarded', now + 1, randomUUID(), 'manual'); // second tap, no change
  await assert.rejects(store.mark(other, tripId, 'kidA', 'dropped', now, randomUUID(), 'manual'), /Trip not found/, 'only the trip crew');
  await assert.rejects(store.mark(guardian, tripId, 'kidA', 'dropped', now, randomUUID(), 'manual'), /not allowed/);
  await assert.rejects(store.mark(crew, tripId, 'kidC', 'boarded', now, randomUUID(), 'manual'), /not on this trip/);
  // Reusing a tap id for a different mark is a client bug: refuse it.
  await assert.rejects(store.mark(crew, tripId, 'kidB', 'boarded', now, tap, 'qr'), /already used/);

  // A late offline mark older than the latest does not change state or notify.
  await store.mark(crew, tripId, 'kidA', 'dropped', now + 2000, randomUUID(), 'manual');
  assert.deepEqual(await store.mark(crew, tripId, 'kidA', 'boarded', now + 1000, randomUUID(), 'manual'), { state: 'dropped', at: now + 2000 });

  const list = await store.list(disp, tripId);
  assert.deepEqual(list.map(r => [r.studentId, r.state]), [['kidB', 'absent'], ['kidA', 'dropped']], 'ordered by roster number');
  await assert.rejects(store.list(other, tripId), /Trip not found/);

  const snap = await trips.guardianSnapshot(guardian, tripId, 'kidA');
  assert.deepEqual(snap.attendance, { state: 'dropped', at: now + 2000 });

  const sent = [];
  const notifier = { async send(m) { sent.push(...m); return m.map(() => ({ ok: true })); } };
  await dispatchDue(pool, notifier);
  assert.ok(!sent.some(m => m.data.kind.startsWith('student_')), 'boarding pushes are held so a wrong tap can be undone');
  await setup.query("UPDATE notification_outbox SET created_at = created_at - interval '61 seconds'");
  await dispatchDue(pool, notifier);
  const kinds = sent.filter(m => m.to === 'tok-a').map(m => m.data.kind).sort();
  // kidA boarded then got off within the hold: only the latest state is pushed.
  assert.deepEqual(kinds, ['student_dropped', 'trip_started'], 'one push for the state that held');
  assert.deepEqual(sent.filter(m => m.to === 'tok-b' && m.data.kind.startsWith('student_')).map(m => m.data.kind), ['student_absent'], 'a child marked absent is told once');
  assert.ok(sent.every(m => !m.body.includes('kidA') && !m.title.includes('kidA')), 'no child id in push copy');

  // A wrong tap undone within the hold sends nothing.
  const kidB = { userId: 'gB', schoolId: 's1', role: 'guardian' };
  await store.mark(crew, tripId, 'kidB', 'boarded', now + 2500, randomUUID(), 'manual');
  await store.mark(crew, tripId, 'kidB', 'cleared', now + 2600, randomUUID(), 'manual');
  await setup.query("UPDATE notification_outbox SET created_at = created_at - interval '61 seconds'");
  await dispatchDue(pool, notifier);
  assert.ok(!sent.some(m => m.to === 'tok-b' && m.data.kind === 'student_boarded'), 'undone tap is not pushed');
  assert.equal((await trips.guardianSnapshot(kidB, tripId, 'kidB')).attendance, null);

  // Board, undo, board again within the hold: one push, for the last tap.
  await store.mark(crew, tripId, 'kidB', 'boarded', now + 2700, randomUUID(), 'manual');
  await store.mark(crew, tripId, 'kidB', 'cleared', now + 2800, randomUUID(), 'manual');
  await store.mark(crew, tripId, 'kidB', 'boarded', now + 2900, randomUUID(), 'manual');
  await setup.query("UPDATE notification_outbox SET created_at = created_at - interval '61 seconds'");
  await dispatchDue(pool, notifier);
  assert.equal(sent.filter(m => m.to === 'tok-b' && m.data.kind === 'student_boarded').length, 1, 'one push for the re-mark');
  await store.mark(crew, tripId, 'kidB', 'cleared', now + 2950, randomUUID(), 'manual');

  // Undo: cleared resets to unmarked.
  assert.deepEqual(await store.mark(crew, tripId, 'kidB', 'cleared', now + 3000, randomUUID(), 'manual'), { state: null, at: null });

  // HTTP validation.
  const http = attendanceHttp(store, async () => crew, () => {});
  const post = body => http(new Request(`http://x/v1/trips/${tripId}/attendance`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  assert.equal((await post({ studentId: 'kidA', kind: 'teleported', recordedAt: now, clientEventId: randomUUID() })).status, 400);
  assert.equal((await post({ studentId: 'kidA', kind: 'boarded', recordedAt: 'x', clientEventId: randomUUID() })).status, 400);
  assert.equal((await post({ studentId: 'kidA', kind: 'boarded', recordedAt: now + 5000, clientEventId: randomUUID() })).status, 200);
  const got = await http(new Request(`http://x/v1/trips/${tripId}/attendance`));
  assert.equal(got.status, 200);
  const upper = randomUUID();
  const postUpper = () => http(new Request(`http://x/v1/trips/${tripId.toUpperCase()}/attendance`, { method: 'POST', body: JSON.stringify({ studentId: 'kidA', kind: 'boarded', recordedAt: now + 6000, clientEventId: upper }), headers: { 'content-type': 'application/json' } }));
  assert.equal((await postUpper()).status, 200);
  assert.equal((await postUpper()).status, 200, 'retry with an uppercase trip id is not a false 409');
  assert.equal((await got.json()).students.find(s => s.studentId === 'kidA').state, 'boarded');

  // A fast phone clock is capped at server time instead of refused (else every mark is lost).
  const fast = await store.mark(crew, tripId, 'kidA', 'dropped', Date.now() + 3_600_000, randomUUID(), 'manual');
  assert.equal(fast.state, 'dropped');
  assert.ok(fast.at <= Date.now(), 'capped to server time');
});

test('attendance copy names no child and shows IST time', () => {
  const at = Date.UTC(2026, 11, 10, 2, 5); // 07:35 IST
  assert.deepEqual(copyFor('student_boarded', { at }), { title: 'Your child boarded the bus', body: 'At 7:35 am. Tap to follow live.' });
  assert.equal(copyFor('student_dropped', {}).body, 'Marked by the bus crew.');
});
