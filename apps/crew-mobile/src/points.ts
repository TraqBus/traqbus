// Pure helpers, no React Native imports, so they run under node:test.
import type { Point } from '../../../packages/capture/src/durable.ts';
import type { Lang } from '../../../packages/i18n/src/index.ts';
import { crewT } from '../../../packages/i18n/src/crew.ts';

export type RawLocation = { timestamp: number; coords: { latitude: number; longitude: number; accuracy: number | null } };

// Readings worse than this are noise for a bus on a road; skip rather than mislead parents.
export const MAX_ACCURACY_M = 100;

// Only an exact repeat of the last captured reading is dropped. No "newer than" filter: a device
// clock jump would otherwise silently discard every later fix. Order comes from sequences.
export function toPoints(locations: RawLocation[], lastCapturedAt: number): Point[] {
  return locations
    .filter(l => l.coords.accuracy !== null && l.coords.accuracy <= MAX_ACCURACY_M)
    .filter(l => Number.isFinite(l.coords.latitude) && Number.isFinite(l.coords.longitude) && Number.isFinite(l.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp)
    .filter((l, i, all) => Math.round(l.timestamp) !== lastCapturedAt && (i === 0 || l.timestamp !== all[i - 1].timestamp))
    .map(l => ({ latitude: l.coords.latitude, longitude: l.coords.longitude, capturedAt: Math.round(l.timestamp) }));
}

export function ago(ms: number | null, now: number, lang: Lang = 'en'): string {
  const t = crewT(lang);
  if (ms === null) return t('age.never');
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return t('age.seconds', { n: s });
  return t('age.minutes', { n: Math.floor(s / 60) });
}
