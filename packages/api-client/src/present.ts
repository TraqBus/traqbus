// Shared wording for the guardian view (web and native), so both apps say the same thing.
// Pure: no React, no I/O.
import type { Snapshot } from './index.ts';

export const CLIENT_STALE_MS = 20_000;

// The line about the child's stop. null when the trip has no route or the child has no stop.
// Minutes count down locally between polls and round up, so "Arriving" means the estimate has
// actually run out; long estimates are hedged. Never an ETA from a stale position.
export function stopLine(snapshot: Snapshot, fetchedAt: number, now: number): string | null {
  const stop = snapshot.stop;
  if (!stop) return null;
  const label = `Your child's stop: ${stop.name}`;
  if (snapshot.status !== 'active') return label;
  const delayed = snapshot.freshness !== 'fresh' || now - fetchedAt > CLIENT_STALE_MS;
  if (delayed) return `${label}. ETA paused until the bus location updates.`;
  if (!snapshot.eta) return label;
  const minutes = Math.ceil((snapshot.eta.etaSeconds - (now - fetchedAt) / 1000) / 60);
  if (minutes < 1) return `Arriving at ${stop.name}`;
  if (minutes >= 15) return `Roughly ${Math.round(minutes / 5) * 5} min to ${stop.name}`;
  return `About ${minutes} min to ${stop.name}`;
}

export const leadLabel = (minutes: number) => `${minutes} min`;

// The child's boarding mark from the bus crew (ADR 0012). Time in the phone's own locale and zone.
export function attendanceLine(snapshot: Snapshot): string | null {
  const a = snapshot.attendance;
  if (!a) return null;
  const at = new Date(a.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (a.state === 'boarded') return `On the bus. Boarded at ${at}.`;
  if (a.state === 'dropped') return `Got off the bus at ${at}.`;
  return 'Marked absent for this trip by the bus crew.';
}
