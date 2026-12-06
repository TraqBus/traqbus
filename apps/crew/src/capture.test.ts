import { describe, expect, it, vi } from 'vitest';
import { Capture, type Fix } from './capture.ts';

const point = { latitude: 26, longitude: 75, capturedAt: 1000 };

describe('Capture sequencing', () => {
  it('assigns strict 1..N sequences in order', async () => {
    const seen: number[] = [];
    const cap = new Capture(async fix => { seen.push(fix.sequence); });
    expect(await cap.offer(point)).toBe('sent');
    expect(await cap.offer(point)).toBe('sent');
    expect(await cap.offer(point)).toBe('sent');
    expect(seen).toEqual([1, 2, 3]);
    expect(cap.committed).toBe(3);
  });

  it('drops a position offered while a send is in flight (no gaps, no concurrency)', async () => {
    let release = () => {};
    const inFlight = new Promise<void>(resolve => { release = resolve; });
    const post = vi.fn().mockReturnValueOnce(inFlight).mockResolvedValue(undefined);
    const cap = new Capture(post);

    const first = cap.offer(point);           // takes the single slot, blocks
    const dropped = await cap.offer(point);    // slot busy -> dropped
    expect(dropped).toBe('dropped');
    release();
    expect(await first).toBe('sent');
    expect(cap.committed).toBe(1);             // only one sequence consumed
    expect(await cap.offer(point)).toBe('sent');
    expect(cap.committed).toBe(2);             // next is 2, not 3 -> no gap from the drop
  });

  it('resends the SAME latched fix on retry, ignoring a newly sampled position', async () => {
    // The real failure mode: a send fails (possibly a lost ACK after the server stored
    // the row). The retry MUST carry byte-identical content for that sequence, or the
    // server's "same sequence, different body -> 409" guard wedges the trip forever.
    const sent: Fix[] = [];
    const post = vi.fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockImplementation(async (fix: Fix) => { sent.push(fix); });
    const cap = new Capture(post);
    const a = { latitude: 26.1, longitude: 75.1, capturedAt: 1000 };
    const b = { latitude: 26.9, longitude: 75.9, capturedAt: 2000 };

    await expect(cap.offer(a)).rejects.toThrow(/network/);
    expect(cap.committed).toBe(0);
    expect(await cap.offer(b)).toBe('sent');   // b offered, but a's content is resent at seq 1
    expect(sent).toEqual([{ sequence: 1, ...a }]);
    expect(cap.committed).toBe(1);
  });

  it('flush() waits out an in-flight send before committed is read', async () => {
    let release = () => {};
    const inFlight = new Promise<void>(resolve => { release = resolve; });
    const post = vi.fn().mockReturnValueOnce(inFlight).mockResolvedValue(undefined);
    const cap = new Capture(post);

    const offered = cap.offer(point);
    expect(cap.committed).toBe(0);             // still in flight when End is tapped
    const flushed = cap.flush();
    release();
    await offered;
    await flushed;
    expect(cap.committed).toBe(1);             // drained -> finalSequence will match the server
  });

  it('flush() resends a latched failed fix so finalSequence matches', async () => {
    const post = vi.fn().mockRejectedValueOnce(new Error('net')).mockResolvedValue(undefined);
    const cap = new Capture(post);
    await expect(cap.offer(point)).rejects.toThrow(/net/);
    expect(cap.committed).toBe(0);
    await cap.flush();
    expect(cap.committed).toBe(1);
  });

  it('flush() throws when the latched resend also fails, so end() can surface it and retry', async () => {
    const post = vi.fn().mockRejectedValue(new Error('still down'));
    const cap = new Capture(post);
    await expect(cap.offer(point)).rejects.toThrow(/still down/);
    await expect(cap.flush()).rejects.toThrow(/still down/);
    expect(cap.committed).toBe(0);         // unchanged -> a re-tap retries the same sequence
  });
});
