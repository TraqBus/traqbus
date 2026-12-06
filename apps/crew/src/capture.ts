// Serializes location fixes into a strict 1..N sequence with no gaps and no
// concurrency. POST /end requires finalSequence to equal BOTH the committed fix
// count and the max committed sequence, so fixes must land in order, one at a time.
// A position offered while a send is in flight is dropped: the bus keeps moving, so
// the next accepted position supersedes it. A failed send does not advance the
// sequence, so the next offer reuses it (the server never recorded the failed one).
export type Point = { latitude: number; longitude: number; capturedAt: number };
export type PostFix = (fix: Point & { sequence: number }) => Promise<void>;

export class Capture {
  #committed = 0;
  #sending = false;

  constructor(private readonly post: PostFix) {}

  get committed(): number {
    return this.#committed;
  }

  async offer(point: Point): Promise<'sent' | 'dropped'> {
    if (this.#sending) return 'dropped';
    this.#sending = true;
    const sequence = this.#committed + 1;
    try {
      await this.post({ sequence, ...point });
      this.#committed = sequence;
      return 'sent';
    } finally {
      this.#sending = false;
    }
  }
}
