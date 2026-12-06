import { describe, expect, it, vi } from 'vitest';
import { Capture } from './capture.ts';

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

  it('does not advance the sequence when a send fails', async () => {
    const post = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue(undefined);
    const cap = new Capture(post);
    await expect(cap.offer(point)).rejects.toThrow(/network/);
    expect(cap.committed).toBe(0);
    expect(await cap.offer(point)).toBe('sent');
    expect(cap.committed).toBe(1);             // retries sequence 1, not 2
  });
});
