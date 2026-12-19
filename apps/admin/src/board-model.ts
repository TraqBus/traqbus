// What the Today board leads with: which trips need the office, the order they are listed in, and
// the counts behind the status sentence. Pure, so it is tested without the page.
import type { TripRow } from './api.ts';

const START_GRACE_MIN = 5;
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const schoolClock = (now = new Date()): string => clock.format(now);
const minutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export type Need = 'lost' | 'notStarted';

// now: the school's clock as HH:MM when the board shows today, otherwise null (another day's
// unstarted trips are not overdue).
export function needOf(trip: TripRow, now: string | null): Need | null {
  if (trip.status === 'active' && trip.signalLost) return 'lost';
  if (trip.status === 'scheduled' && trip.plannedStart && now
    && minutes(now) >= minutes(trip.plannedStart) + (trip.delay?.minutes ?? 0) + START_GRACE_MIN) return 'notStarted';
  return null;
}

// Trips that need someone first, then by start time; trips with no time last.
export function boardOrder(trips: TripRow[], now: string | null): TripRow[] {
  const key = (t: TripRow) => (needOf(t, now) ? '0' : '1') + (t.plannedStart ?? '99');
  return [...trips].sort((a, b) => key(a).localeCompare(key(b)));
}

export function boardCounts(trips: TripRow[], now: string | null) {
  const of = (status: TripRow['status']) => trips.filter(t => t.status === status).length;
  return { needs: trips.filter(t => needOf(t, now)).length, active: of('active'), scheduled: of('scheduled'), completed: of('completed'), cancelled: of('cancelled') };
}
