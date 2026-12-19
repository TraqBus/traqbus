// What the Today board leads with: which trips need the office, the order they are listed in, and
// the counts behind the status sentence. Pure, so it is tested without the page.
import type { TripRow } from './api.ts';

const START_GRACE_MIN = 5;
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const schoolClock = (now = new Date()): string => clock.format(now);
const minutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

// When the trip should start, counting a delay the office has already reported. Null: no time set.
export function dueTime(trip: TripRow): string | null {
  if (!trip.plannedStart) return null;
  const m = Math.min(minutes(trip.plannedStart) + (trip.delay?.minutes ?? 0), 24 * 60 - 1);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export type Need = 'lost' | 'notStarted';

// now: the school's clock as HH:MM when the board was read, if it shows that day; otherwise null
// (another day's unstarted trips are not overdue).
export function needOf(trip: TripRow, now: string | null): Need | null {
  if (trip.status === 'active' && trip.signalLost) return 'lost';
  const due = dueTime(trip);
  if (trip.status === 'scheduled' && due && now && minutes(now) >= minutes(due) + START_GRACE_MIN) return 'notStarted';
  return null;
}

// Lost buses first, then trips that should have started, then by due time; no time goes last.
export function boardOrder(trips: TripRow[], now: string | null): TripRow[] {
  const rank = { lost: '0', notStarted: '1' };
  const key = (t: TripRow) => { const need = needOf(t, now); return (need ? rank[need] : '2') + (dueTime(t) ?? '99'); };
  return [...trips].sort((a, b) => key(a).localeCompare(key(b)));
}

export function boardCounts(trips: TripRow[], now: string | null) {
  const of = (status: TripRow['status']) => trips.filter(t => t.status === status).length;
  const need = (n: Need) => trips.filter(t => needOf(t, now) === n).length;
  return { lost: need('lost'), late: need('notStarted'), noTime: trips.filter(t => t.status === 'scheduled' && !t.plannedStart).length,
    active: of('active'), scheduled: of('scheduled'), completed: of('completed'), cancelled: of('cancelled') };
}
