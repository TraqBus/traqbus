// Boarding marks on the crew phone (ADR 0012). A tap shows at once and is queued; the queue
// sends in order and survives weak signal (and, with durable storage, an app restart). Each
// mark carries its own clientEventId, so a resend after a lost response is stored once.
import type { AttendanceRow, AttendanceState, Mark, MarkKind } from './index.ts';
import { ApiError } from './index.ts';
import type { Lang } from '../../i18n/src/index.ts';
import { crewT, type CrewKey } from '../../i18n/src/crew.ts';

export interface MarkStorage { load(): Promise<Mark[]>; save(marks: Mark[]): Promise<void> }
export const memoryMarks = (): MarkStorage => { let kept: Mark[] = []; return { async load() { return kept; }, async save(m) { kept = m; } }; };

// What the crew taps next for a student: board, then drop off.
export function nextKind(state: AttendanceState | null): MarkKind | null {
  return state === null || state === 'absent' ? 'boarded' : state === 'boarded' ? 'dropped' : null;
}

export const stateLabel = (state: AttendanceState | null, lang: Lang = 'en') =>
  crewT(lang)(state === 'boarded' ? 'state.boarded' : state === 'dropped' ? 'state.dropped' : state === 'absent' ? 'state.absent' : 'state.none');
// The crew's word for a mark ("Boarded", "Undo").
export const markKey = (kind: MarkKind): CrewKey =>
  kind === 'boarded' ? 'mark.boarded' : kind === 'dropped' ? 'mark.dropped' : kind === 'absent' ? 'mark.absent' : 'mark.undo';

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
  // Every storage read-modify-write runs on this one chain, so a tap during a send is never
  // overwritten by the send removing its mark.
  private chain: Promise<unknown> = Promise.resolve();
  private flushing: Promise<Rejected[]> | null = null;
  private locked<T>(work: () => Promise<T>): Promise<T> {
    const next = this.chain.then(work);
    this.chain = next.catch(() => undefined);
    return next;
  }
  private storage: MarkStorage;
  private send: (mark: Mark) => Promise<unknown>;
  constructor(storage: MarkStorage, send: (mark: Mark) => Promise<unknown>) { this.storage = storage; this.send = send; }

  pending(): Promise<Mark[]> { return this.locked(() => this.storage.load()); }

  add(mark: Mark): Promise<void> {
    return this.locked(async () => this.storage.save([...(await this.storage.load()), mark]));
  }

  // Sends queued marks in order. Stops at the first network or server failure (kept for the next
  // try). A mark the server refuses (4xx other than 401/408/429) is dropped and reported, so one
  // bad mark cannot block the rest.
  flush(): Promise<Rejected[]> {
    const run = async () => {
      const rejected: Rejected[] = [];
      for (;;) {
        const [head] = await this.locked(() => this.storage.load());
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
        // Remove by id: marks added while this one was sending stay queued.
        await this.locked(async () => this.storage.save((await this.storage.load()).filter(m => m.clientEventId !== head.clientEventId)));
      }
    };
    // One flush at a time; a second caller waits for the running one and then runs.
    const previous = this.flushing ?? Promise.resolve([]);
    const result = previous.catch(() => []).then(run);
    this.flushing = result;
    return result;
  }
}

// Boarding card QR: a version prefix and the opaque student id. No name, no school: a lost card
// reveals nothing, and the server still checks the student is on the scanning crew's trip.
const QR_PREFIX = 'TQB1:';
export const cardPayload = (studentId: string) => QR_PREFIX + studentId;
export function parseCard(text: string): string | null {
  if (!text.startsWith(QR_PREFIX)) return null;
  const id = text.slice(QR_PREFIX.length);
  return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : null;
}

// What a scan does. The crew picks the mode, so a card shown twice at the door can never mark a
// child as dropped off: in boarding mode a second scan only says "already on the bus". In
// drop-off mode a child never marked on board is flagged, not dropped (it may be the wrong card).
// The same card read again within a few seconds (many camera frames) is ignored.
export const RESCAN_MS = 4000;
export type ScanMode = 'boarding' | 'dropoff';
export type ScanOutcome = { kind: 'mark'; studentId: string; mark: 'boarded' | 'dropped'; rosterNumber: string }
  | { kind: 'not-a-card' } | { kind: 'not-on-trip' } | { kind: 'repeat' }
  | { kind: 'already'; rosterNumber: string; state: AttendanceState } | { kind: 'not-boarded'; rosterNumber: string };
export function scanOutcome(text: string, rows: AttendanceRow[], last: { studentId: string; at: number } | null, now: number, mode: ScanMode): ScanOutcome {
  const studentId = parseCard(text);
  if (!studentId) return { kind: 'not-a-card' };
  if (last && last.studentId === studentId && now - last.at < RESCAN_MS) return { kind: 'repeat' };
  const row = rows.find(r => r.studentId === studentId);
  if (!row) return { kind: 'not-on-trip' };
  const roll = row.rosterNumber;
  if (mode === 'boarding') {
    return row.state === 'boarded' || row.state === 'dropped' ? { kind: 'already', rosterNumber: roll, state: row.state }
      : { kind: 'mark', studentId, mark: 'boarded', rosterNumber: roll };
  }
  if (row.state === 'dropped') return { kind: 'already', rosterNumber: roll, state: 'dropped' };
  return row.state === 'boarded' ? { kind: 'mark', studentId, mark: 'dropped', rosterNumber: roll } : { kind: 'not-boarded', rosterNumber: roll };
}

// The camera reports the same unusable code on every frame: announce (show and buzz) a scan note
// once, but always announce a different child even with the same text ("Boarded" twice).
export function shouldAnnounce(last: { key: string; at: number } | null, text: string, roll: string | undefined, now: number) {
  const key = `${roll ?? ''}|${text}`;
  return !last || last.key !== key || now - last.at >= RESCAN_MS ? { key, at: now } : null;
}

// Before ending a trip: children still marked on the bus. A swapped card at drop-off leaves the
// child who really got off marked on board, so this list is where a swap shows up.
export function stillOnBusText(rolls: string[], lang: Lang = 'en'): string | null {
  if (!rolls.length) return null;
  const t = crewT(lang);
  const shown = rolls.slice(0, 12).map(roll => t('board.roll', { roll })).join(', ');
  return t('still.list', { rolls: rolls.length > 12 ? t('still.more', { rolls: shown, n: rolls.length - 12 }) : shown });
}
