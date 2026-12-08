// Pure helpers, no React Native imports, so they run under node:test.
import type { Point } from '../../../packages/capture/src/durable.ts';

export type RawLocation = { timestamp: number; coords: { latitude: number; longitude: number; accuracy: number | null } };

// Readings worse than this are noise for a bus on a road; skip rather than mislead parents.
export const MAX_ACCURACY_M = 100;

export function toPoints(locations: RawLocation[], lastCapturedAt: number): Point[] {
  return locations
    .filter(l => l.coords.accuracy !== null && l.coords.accuracy <= MAX_ACCURACY_M)
    .filter(l => Number.isFinite(l.coords.latitude) && Number.isFinite(l.coords.longitude))
    .sort((a, b) => a.timestamp - b.timestamp)
    .filter(l => l.timestamp > lastCapturedAt)
    .map(l => ({ latitude: l.coords.latitude, longitude: l.coords.longitude, capturedAt: Math.round(l.timestamp) }));
}

export function ago(ms: number | null, now: number): string {
  if (ms === null) return 'never';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  return `${Math.floor(s / 60)}m ago`;
}
