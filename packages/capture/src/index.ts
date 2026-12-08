// Serializes location fixes into a strict 1..N sequence with no gaps and no
// concurrency. POST /end requires finalSequence to equal BOTH the committed fix
// count and the max committed sequence, so fixes must land in order, one at a time.
// A position offered while a send is in flight is dropped: the bus keeps moving, so
// the next accepted position supersedes it.
//
// Ingest is at-least-once. If a send fails AFTER the server committed the row but the
// ACK was lost, the sequence is spoken for server-side. So on failure we LATCH the
// exact fix (sequence + the coordinates captured at assignment) and resend THAT tuple
// byte-identically on the next offer, ignoring newly sampled points, until it
// succeeds. Re-sampling a new coordinate onto the latched sequence would make the
// server's idempotency guard (same sequence, different body -> 409) wedge the trip
// permanently. Only once the fix commits do we release the latch and sample fresh.
export type Point = { latitude: number; longitude: number; capturedAt: number };
export type Fix = Point & { sequence: number };
export type PostFix = (fix: Fix) => Promise<void>;

export class Capture {
  #committed = 0;
  #sending = false;
  #pending: Fix | null = null;
  #inflight: Promise<'sent' | 'dropped'> | null = null;

  readonly #post: PostFix;

  constructor(post: PostFix) {
    this.#post = post;
  }

  get committed(): number {
    return this.#committed;
  }

  offer(point: Point): Promise<'sent' | 'dropped'> {
    if (this.#sending) return Promise.resolve('dropped');
    this.#sending = true;
    // Resend a latched fix from a prior failure (same sequence, same content);
    // otherwise bind this new point to the next sequence.
    const fix = this.#pending ?? { sequence: this.#committed + 1, ...point };
    this.#pending = fix;
    const run = (async (): Promise<'sent' | 'dropped'> => {
      try {
        await this.#post(fix);
        this.#committed = fix.sequence;
        this.#pending = null;
        return 'sent';
      } finally {
        this.#sending = false;
      }
    })();
    this.#inflight = run;
    return run;
  }

  // Called before POST /end: wait out an in-flight send so #committed reflects what
  // the server stored, then make one attempt to resend a latched (previously failed)
  // fix so finalSequence matches the server's count/max. If that resend fails it
  // throws, so end() surfaces it and the driver can tap End again to retry.
  async flush(): Promise<void> {
    await this.#inflight?.catch(() => undefined);
    if (this.#pending) await this.offer(this.#pending);
  }
}
