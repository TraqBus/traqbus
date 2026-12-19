// Pure helpers for the route editor (no React), so they are unit tested directly.
import type { Route, RouteStop } from './api.ts';
import type { Msg } from './messages.ts';

// A stop as edited: the location is one text field, because pasting "28.6139, 77.2090" from a
// map app is how a school office will actually enter it.
export type DraftStop = { id: string; name: string; location: string; time?: string };
export type Draft = { id: string; name: string; version?: number; stops: DraftStop[] };

export const newId = () => crypto.randomUUID();

// "lat, lng" (comma or space separated, as copied from Google Maps or OSM). null if invalid.
export function parseLocation(text: string): { lat: number; lng: number } | null {
  const parts = text.trim().split(/[\s,]+/).filter(Boolean);
  if (parts.length !== 2) return null;
  const [lat, lng] = parts.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

export const formatLocation = (s: RouteStop) => `${s.lat}, ${s.lng}`;

export const toDraft = (r: Route): Draft => ({
  id: r.id, name: r.name, version: r.version,
  stops: r.stops.map(s => ({ id: s.id, name: s.name, location: formatLocation(s), time: s.time ?? '' })),
});

export const emptyDraft = (): Draft => ({ id: newId(), name: '', stops: [] });

// Validates a draft into API stops, or returns the first problem as a message to translate.
export function toStops(draft: Draft): { stops: RouteStop[] } | { problem: Msg } {
  if (!draft.name.trim()) return { problem: { key: 'routes.problem.name' } };
  const stops: RouteStop[] = [];
  for (const [i, s] of draft.stops.entries()) {
    if (!s.name.trim()) return { problem: { key: 'routes.problem.stopName', vars: { n: i + 1 } } };
    const at = parseLocation(s.location);
    if (!at) return { problem: { key: 'routes.problem.stopLocation', vars: { n: i + 1, name: s.name.trim() } } };
    stops.push({ id: s.id, name: s.name.trim(), ...at, time: s.time || null });
  }
  return { stops };
}

// The return leg: same stops in reverse order, as a new route. Stop ids are scoped to a route,
// so they are kept, which lets student assignments be copied across unchanged. Times are not copied:
// the bus comes back at another hour.
export function reversedCopy(route: Route): Draft {
  const base = route.name.replace(/ \(return\)$/, '');
  return {
    id: newId(),
    name: route.name.endsWith(' (return)') ? base : `${base} (return)`,
    stops: [...route.stops].reverse().map(s => ({ id: s.id, name: s.name, location: formatLocation(s) })),
  };
}

export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
