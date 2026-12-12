// Pure presentation logic (no React Native imports) so it runs under node:test.
import type { Freshness, Snapshot, TripRow } from '../../../packages/api-client/src/index.ts';
import { translator, type Key, type Lang } from '../../../packages/i18n/src/index.ts';

export const FRESHNESS: Record<Freshness, { label: Key; tone: 'live' | 'warn' | 'idle' }> = {
  fresh: { label: 'fresh.fresh', tone: 'live' },
  stale: { label: 'fresh.stale', tone: 'warn' },
  unavailable: { label: 'fresh.unavailable', tone: 'idle' },
  completed: { label: 'fresh.completed', tone: 'idle' },
};

// The trip a parent most likely wants: an active one, else the next scheduled, else the latest done.
export function pickTrip(trips: TripRow[], studentId: string): TripRow | null {
  const mine = trips.filter(t => t.studentIds.includes(studentId));
  return mine.find(t => t.status === 'active') ?? mine.find(t => t.status === 'scheduled') ?? mine.at(-1) ?? null;
}

// Never present an old point as live: age comes from the server's receive age at fetch time.
export function ageText(snapshot: Snapshot, fetchedAt: number, now: number, lang: Lang = 'en'): string | null {
  if (!snapshot.latest || snapshot.freshness === 'completed') return null;
  const t = translator(lang);
  const seconds = Math.max(0, Math.round((snapshot.latest.receiveAgeMs + (now - fetchedAt)) / 1000));
  return seconds < 60 ? t('age.seconds', { n: seconds }) : t('age.minutes', { n: Math.floor(seconds / 60) });
}

// Poll fast while the bus is moving, slowly otherwise, never in the background.
export function pollInterval(snapshot: Snapshot | null): number {
  if (!snapshot) return 5000;
  return snapshot.status === 'active' ? 5000 : snapshot.status === 'scheduled' ? 30_000 : 0;
}

// Notification payload -> which trip and child to open. Ignores anything malformed.
export function routeFromNotification(data: unknown): { tripId: string; studentId: string } | null {
  if (!data || typeof data !== 'object') return null;
  const { tripId, studentIds } = data as { tripId?: unknown; studentIds?: unknown };
  if (typeof tripId !== 'string' || !Array.isArray(studentIds) || typeof studentIds[0] !== 'string') return null;
  return { tripId, studentId: studentIds[0] };
}

// If our own polling has failed for a while, the last answer is not "Live" any more, whatever
// it said when it arrived. Degrade to stale on the client too.
export const CLIENT_STALE_MS = 20_000;
export function effectiveFreshness(snapshot: Snapshot, fetchedAt: number, now: number): Freshness {
  if (snapshot.freshness === 'fresh' && now - fetchedAt > CLIENT_STALE_MS) return 'stale';
  return snapshot.freshness;
}
