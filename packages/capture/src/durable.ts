// Durable capture for the native crew app. Every fix gets its sequence and is written to
// storage before any network attempt, so an app kill, reboot or dead zone loses nothing.
// Sending is strictly in order and a stored fix is never modified, so every retry is
// byte-identical (the server dedupes on sequence + body). Storage is an interface: SQLite
// on the phone, memory in tests.
export type Point = { latitude: number; longitude: number; capturedAt: number };
export type QueuedFix = Point & { sequence: number };

export interface FixStore {
  lastSequence(session: string): Promise<number>;
  append(session: string, fix: QueuedFix): Promise<void>;
  head(session: string): Promise<QueuedFix | null>;
  remove(session: string, sequence: number): Promise<void>;
  pending(session: string): Promise<number>;
}

export class DurableCapture {
  readonly #store: FixStore;
  readonly #session: string;
  #draining: Promise<'drained' | 'blocked'> | null = null;

  constructor(store: FixStore, session: string) {
    this.#store = store;
    this.#session = session;
  }

  async capture(point: Point): Promise<QueuedFix> {
    const fix = { sequence: (await this.#store.lastSequence(this.#session)) + 1, ...point };
    await this.#store.append(this.#session, fix);
    return fix;
  }

  // Send queued fixes oldest first. Stops at the first failure and keeps that fix at the head.
  // Concurrent callers share one pass so a fix is never in flight twice.
  drain(post: (fix: QueuedFix) => Promise<void>): Promise<'drained' | 'blocked'> {
    this.#draining ??= (async () => {
      try {
        for (let fix = await this.#store.head(this.#session); fix; fix = await this.#store.head(this.#session)) {
          try {
            await post(fix);
          } catch {
            return 'blocked' as const;
          }
          await this.#store.remove(this.#session, fix.sequence);
        }
        return 'drained' as const;
      } finally {
        this.#draining = null;
      }
    })();
    return this.#draining;
  }

  pending(): Promise<number> {
    return this.#store.pending(this.#session);
  }

  // The trip can only end once everything captured is on the server.
  async finalSequence(post: (fix: QueuedFix) => Promise<void>): Promise<number> {
    if ((await this.drain(post)) === 'blocked') throw new Error('Fixes still waiting to upload');
    return this.#store.lastSequence(this.#session);
  }
}

export function memoryFixStore(): FixStore {
  const queues = new Map<string, { last: number; fixes: QueuedFix[] }>();
  const q = (s: string) => queues.get(s) ?? queues.set(s, { last: 0, fixes: [] }).get(s)!;
  return {
    async lastSequence(s) { return q(s).last; },
    async append(s, fix) { q(s).fixes.push(fix); q(s).last = fix.sequence; },
    async head(s) { return q(s).fixes[0] ?? null; },
    async remove(s, sequence) { const f = q(s).fixes; if (f[0]?.sequence === sequence) f.shift(); },
    async pending(s) { return q(s).fixes.length; },
  };
}
