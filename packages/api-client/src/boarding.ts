// Boarding marks on the crew phone (ADR 0012). A tap shows at once and is queued; the queue
// sends in order and survives weak signal (and, with durable storage, an app restart). Each
// mark carries its own clientEventId, so a resend after a lost response is stored once.
import type { AttendanceRow, AttendanceState, Mark, MarkKind } from './index.ts';
import { ApiError } from './index.ts';

export interface MarkStorage { load(): Promise<Mark[]>; save(marks: Mark[]): Promise<void> }
export const memoryMarks = (): MarkStorage => { let kept: Mark[] = []; return { async load() { return kept; }, async save(m) { kept = m; } }; };

// What the crew taps next for a student: board, then drop off.
export function nextKind(state: AttendanceState | null): MarkKind | null {
  return state === null || state === 'absent' ? 'boarded' : state === 'boarded' ? 'dropped' : null;
}

export const stateLabel = (state: AttendanceState | null) =>
  state === 'boarded' ? 'On bus' : state === 'dropped' ? 'Dropped off' : state === 'absent' ? 'Absent' : 'Not marked';

// Server rows with the unsent marks applied on top (latest recordedAt wins, as on the server).
export function withPending(rows: AttendanceRow[], pending: Mark[]): AttendanceRow[] {
  return rows.map(row => {
    let state = row.state, at = row.at ?? -1;
    for (const m of pending) {
      if (m.studentId !== row.studentId || m.recordedAt < at) continue;
      at = m.recordedAt;
      state = m.kind === 'cleared' ? null : m.kind;
    }
    return { ...row, state, at: state === null ? null : at };
  });
}

export type Rejected = { mark: Mark; reason: string };

export class MarkQueue {
  private sending: Promise<void> | null = null;
  private storage: MarkStorage;
  private send: (mark: Mark) => Promise<unknown>;
  constructor(storage: MarkStorage, send: (mark: Mark) => Promise<unknown>) { this.storage = storage; this.send = send; }

  pending(): Promise<Mark[]> { return this.storage.load(); }

  async add(mark: Mark): Promise<void> {
    await this.storage.save([...(await this.storage.load()), mark]);
  }

  // Sends queued marks in order. Stops at the first network or server failure (kept for the next
  // try). A mark the server refuses (4xx other than 401/408/429) is dropped and reported, so one
  // bad mark cannot block the rest.
  flush(): Promise<Rejected[]> {
    const run = async () => {
      const rejected: Rejected[] = [];
      for (;;) {
        const [head, ...rest] = await this.storage.load();
        if (!head) return rejected;
        try {
          await this.send(head);
        } catch (error) {
          const status = error instanceof ApiError ? error.status : 0;
          if (status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429) {
            const body = (error as ApiError).body as { error?: string } | null;
            rejected.push({ mark: head, reason: body?.error ?? `Refused (${status})` });
          } else return rejected;
        }
        await this.storage.save(rest);
      }
    };
    // One flush at a time; a second caller waits for the running one and then runs.
    const previous = this.sending ?? Promise.resolve();
    let result!: Promise<Rejected[]>;
    this.sending = previous.then(() => { result = run(); return result.then(() => undefined, () => undefined); });
    return this.sending.then(() => result);
  }
}
