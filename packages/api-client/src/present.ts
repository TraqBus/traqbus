// Shared wording for the guardian view (web and native), so both apps say the same thing.
// Pure: no React, no I/O.
import type { Snapshot } from './index.ts';

export const CLIENT_STALE_MS = 20_000;

// The line under the trip status about the child's stop. null when the trip has no route or the
// child has no stop. Minutes count down locally between polls; long estimates are hedged.
export function stopLine(snapshot: Snapshot, fetchedAt: number, now: number): string | null {
  const stop = snapshot.stop;
  if (!stop) return null;
  if (snapshot.status !== 'active') return `Stop: ${stop.name}`;
  const delayed = snapshot.freshness !== 'fresh' || now - fetchedAt > CLIENT_STALE_MS;
  if (delayed) return `Stop: ${stop.name}. Location delayed, ETA paused.`;
  if (!snapshot.eta) return `Stop: ${stop.name}`;
  const minutes = Math.round((snapshot.eta.etaSeconds - (now - fetchedAt) / 1000) / 60);
  if (minutes < 1) return `Arriving at ${stop.name}`;
  if (minutes >= 15) return `Roughly ${Math.round(minutes / 5) * 5} min to ${stop.name}`;
  return `About ${minutes} min to ${stop.name}`;
}

export const leadLabel = (minutes: number) => `${minutes} min before`;
