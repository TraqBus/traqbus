import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../packages/api-client/src/index.ts';
import { MarkQueue, memoryMarks, nextKind, stateLabel, withPending } from '../packages/api-client/src/boarding.ts';

const mark = (studentId, kind, recordedAt) => ({ studentId, kind, recordedAt, clientEventId: `${studentId}-${recordedAt}` });

test('next tap boards, then drops off, then nothing', () => {
  assert.equal(nextKind(null), 'boarded');
  assert.equal(nextKind('absent'), 'boarded');
  assert.equal(nextKind('boarded'), 'dropped');
  assert.equal(nextKind('dropped'), null);
  assert.equal(stateLabel(null), 'Not marked');
});

test('unsent marks apply over server rows by latest time', () => {
  const rows = [{ studentId: 'a', rosterNumber: '1', state: 'boarded', at: 100 }, { studentId: 'b', rosterNumber: '2', state: null, at: null }];
  const shown = withPending(rows, [mark('a', 'dropped', 200), mark('a', 'boarded', 50), mark('b', 'boarded', 10), mark('b', 'cleared', 20)]);
  assert.deepEqual(shown.map(r => [r.studentId, r.state, r.at]), [['a', 'dropped', 200], ['b', null, null]]);
});

test('queue sends in order, keeps marks on network failure, drops refused ones', async () => {
  const sent = [];
  let offline = true;
  const q = new MarkQueue(memoryMarks(), async m => {
    if (offline) throw new TypeError('fetch failed');
    if (m.studentId === 'gone') throw new ApiError(404, { error: 'Student is not on this trip' });
    sent.push(m.clientEventId);
  });
  await q.add(mark('a', 'boarded', 1));
  await q.add(mark('gone', 'boarded', 2));
  await q.add(mark('b', 'boarded', 3));
  assert.deepEqual(await q.flush(), []);
  assert.equal((await q.pending()).length, 3, 'nothing lost offline');
  offline = false;
  const [rejected, again] = await Promise.all([q.flush(), q.flush()]);
  assert.deepEqual(rejected.map(r => r.reason), ['Student is not on this trip']);
  assert.deepEqual(again, []);
  assert.deepEqual(sent, ['a-1', 'b-3'], 'each sent once, in order, even with two flushes at once');
  assert.equal((await q.pending()).length, 0);
});

test('a tap while a mark is sending is not lost', async () => {
  let release;
  const sent = [];
  const q = new MarkQueue(memoryMarks(), async m => { if (m.studentId === 'a') await new Promise(r => { release = r; }); sent.push(m.studentId); });
  await q.add(mark('a', 'boarded', 1));
  const flushing = q.flush();
  await new Promise(r => setTimeout(r, 5));
  await q.add(mark('b', 'boarded', 2)); // tapped while 'a' is in flight
  release();
  await flushing;
  await q.flush();
  assert.deepEqual(sent, ['a', 'b']);
  assert.equal((await q.pending()).length, 0);
});

test('401 and 5xx keep the mark for later', async () => {
  for (const status of [401, 503]) {
    const q = new MarkQueue(memoryMarks(), async () => { throw new ApiError(status, null); });
    await q.add(mark('a', 'boarded', 1));
    await q.flush();
    assert.equal((await q.pending()).length, 1);
  }
});

test('boarding cards: payload round trip and scan outcomes', async () => {
  const { cardPayload, parseCard, scanOutcome } = await import('../packages/api-client/src/boarding.ts');
  assert.equal(parseCard(cardPayload('stu_1')), 'stu_1');
  assert.equal(parseCard('https://evil.example/x'), null);
  assert.equal(parseCard('TQB1:../etc'), null);
  const rows = [{ studentId: 'a', rosterNumber: '7', state: null, at: null }, { studentId: 'b', rosterNumber: '8', state: 'dropped', at: 1 },
    { studentId: 'c', rosterNumber: '9', state: 'boarded', at: 1 }];
  assert.deepEqual(scanOutcome('TQB1:a', rows, null, 0, 'boarding'), { kind: 'mark', studentId: 'a', mark: 'boarded', rosterNumber: '7' });
  assert.deepEqual(scanOutcome('TQB1:a', rows, { studentId: 'a', at: 0 }, 1000, 'boarding'), { kind: 'repeat' });
  // A card shown again at the door, any time later, never drops the child in boarding mode.
  assert.deepEqual(scanOutcome('TQB1:c', rows, null, 600_000, 'boarding'), { kind: 'already', rosterNumber: '9', state: 'boarded' });
  assert.deepEqual(scanOutcome('TQB1:c', rows, null, 0, 'dropoff'), { kind: 'mark', studentId: 'c', mark: 'dropped', rosterNumber: '9' });
  assert.deepEqual(scanOutcome('TQB1:a', rows, null, 0, 'dropoff'), { kind: 'not-boarded', rosterNumber: '7' }, 'never on board: flag, do not drop');
  assert.deepEqual(scanOutcome('TQB1:b', rows, null, 0, 'dropoff'), { kind: 'already', rosterNumber: '8', state: 'dropped' });
  assert.deepEqual(scanOutcome('TQB1:zz', rows, null, 0, 'boarding'), { kind: 'not-on-trip' });
  assert.deepEqual(scanOutcome('hello', rows, null, 0, 'dropoff'), { kind: 'not-a-card' });
});

test('scan notes: a second child with the same text is announced; the same frame is not', async () => {
  const { shouldAnnounce } = await import('../packages/api-client/src/boarding.ts');
  const first = shouldAnnounce(null, 'Boarded', '7', 0);
  assert.ok(first);
  assert.equal(shouldAnnounce(first, 'Boarded', '7', 1000), null, 'same child, same note: once');
  assert.ok(shouldAnnounce(first, 'Boarded', '8', 1000), 'another child: announce');
  assert.ok(shouldAnnounce(first, 'Boarded', '7', 5000), 'after the window: announce');
});

test('end-of-trip check lists children still marked on the bus', async () => {
  const { stillOnBusText } = await import('../packages/api-client/src/boarding.ts');
  assert.equal(stillOnBusText([]), null);
  assert.equal(stillOnBusText(['12', '30']), 'Still marked on the bus: Roll 12, Roll 30. Check the seats before ending.');
  assert.match(stillOnBusText(Array.from({ length: 15 }, (_, i) => String(i))), /and 3 more\. Check the seats/);
  assert.equal(stillOnBusText(['12'], 'hi'), 'अभी भी बस में दर्ज: रोल 12। खत्म करने से पहले सीटें देख लें।');
  assert.equal(stateLabel(null, 'hi'), 'निशान नहीं');
});
