// Pure route progress and ETA (ADR 0010). No I/O: callers pass stops, a position and recent
// samples. A road-network or learned model can replace this behind the same functions.

export type LatLng = { lat: number; lng: number };
export type Stop = LatLng & { id: string };
export type Sample = LatLng & { at: number }; // at: epoch ms

// Proposed defaults, pending approval in ADR 0010.
export const DETOUR_FACTOR = 1.3;
export const OFF_ROUTE_M = 300;
export const BACKTRACK_M = 200;
export const REACHED_M = 50;
export const DWELL_S = 30;
export const SPEED_WINDOW_MS = 180_000;
export const MIN_SPEED_MPS = 10 / 3.6;
export const MAX_SPEED_MPS = 50 / 3.6;
export const DEFAULT_SPEED_MPS = 20 / 3.6;
// Guardian-chosen alert lead times in minutes (ADR 0010, approved); default when unset.
// 0 = the guardian turned bus-near alerts off (ADR 0017).
export const LEAD_OPTIONS_MIN = [0, 5, 10, 15, 20, 30] as const;
export const DEFAULT_LEAD_MIN = 10;
export const MAX_LEAD_S = 30 * 60;
// Guardians who chose a lead of FOLLOW_UP_FROM_MIN or more also get a second, short alert.
export const FOLLOW_UP_FROM_MIN = 15;
export const FOLLOW_UP_LEAD_MIN = 5;
// Straight-line geofence, independent of path snapping, so a wrong snap cannot swallow an alert.
export const NEAR_DIRECT_M = 800;
// The bus must get at least this much closer between fixes; filters GPS jitter while parked.
export const APPROACH_MIN_M = 10;
// Slack on top of the fastest plausible travel when advancing progress between evaluations.
export const ADVANCE_SLACK_M = 300;
// No alert from a position older than this (matches the server's 30 s freshness rule).
export const ALERT_MAX_AGE_MS = 30_000;

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversine(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Cumulative along-path distance at each stop (metres), stop 0 at 0.
export function cumulative(stops: Stop[]): number[] {
  const out = [0];
  for (let i = 1; i < stops.length; i++) out.push(out[i - 1] + haversine(stops[i - 1], stops[i]));
  return out;
}

export type Progress =
  | { onRoute: true; along: number; offset: number }
  | { onRoute: false; offset: number };

// Project a position onto the stop-to-stop path. `previous` (metres) stops a loop-shaped route
// from snapping backwards onto an earlier segment that passes nearby.
export function locate(stops: Stop[], position: LatLng, previous?: number): Progress {
  const cum = cumulative(stops);
  let best: { along: number; offset: number } | undefined;
  let nearest = Infinity;
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    // Local equirectangular frame around a; accurate to well under a metre at segment scale.
    const k = Math.cos(rad(a.lat));
    const bx = rad(b.lng - a.lng) * k * R, by = rad(b.lat - a.lat) * R;
    const px = rad(position.lng - a.lng) * k * R, py = rad(position.lat - a.lat) * R;
    const len2 = bx * bx + by * by;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
    const offset = Math.hypot(px - t * bx, py - t * by);
    nearest = Math.min(nearest, offset);
    const along = cum[i] + t * (cum[i + 1] - cum[i]);
    if (offset > OFF_ROUTE_M) continue;
    if (previous !== undefined && along < previous - BACKTRACK_M) continue;
    if (!best || offset < best.offset) best = { along, offset };
  }
  if (stops.length === 1) nearest = haversine(stops[0], position);
  return best ? { onRoute: true, ...best } : { onRoute: false, offset: nearest };
}

// Recent ground speed in m/s from samples in the last SPEED_WINDOW_MS, clamped. Default when
// there is under 30 s of history.
export function recentSpeed(samples: Sample[]): number {
  if (samples.length < 2) return DEFAULT_SPEED_MPS;
  const sorted = [...samples].sort((x, y) => x.at - y.at);
  const end = sorted[sorted.length - 1].at;
  const window = sorted.filter(s => s.at >= end - SPEED_WINDOW_MS);
  const span = (end - window[0].at) / 1000;
  if (span < 30) return DEFAULT_SPEED_MPS;
  let distance = 0;
  for (let i = 1; i < window.length; i++) distance += haversine(window[i - 1], window[i]);
  return Math.max(MIN_SPEED_MPS, Math.min(MAX_SPEED_MPS, distance / span));
}

export type StopEta = { stopId: string; distanceM: number; etaSeconds: number; basis: 'route' | 'direct' };

// ETAs for stops not yet reached. `reachedAlong` is the furthest progress seen this trip, so a
// stop once reached stays reached even if the bus is later off the path. Progress is capped by
// advance() using `elapsedMs` since the evaluation that produced reachedAlong.
export function stopEtas(stops: Stop[], position: LatLng, speedMps: number, reachedAlong?: number, elapsedMs = Infinity): { etas: StopEta[]; along?: number } {
  if (stops.length === 0) return { etas: [], along: reachedAlong };
  const cum = cumulative(stops);
  const progress = locate(stops, position, reachedAlong);
  const along = advance(reachedAlong, progress.onRoute ? progress.along : undefined, elapsedMs);
  const passed = along ?? -Infinity;
  const pending = stops.map((s, i) => ({ s, i })).filter(({ i }) => cum[i] > passed + REACHED_M);
  if (pending.length === 0) return { etas: [], along };
  const etas: StopEta[] = [];
  if (progress.onRoute && along !== undefined) {
    pending.forEach(({ s, i }, n) => {
      const distanceM = (cum[i] - along) * DETOUR_FACTOR;
      etas.push({ stopId: s.id, distanceM, etaSeconds: distanceM / speedMps + n * DWELL_S, basis: 'route' });
    });
  } else {
    // Off the path: measure straight to the next pending stop, then along the path after it.
    const first = pending[0];
    const lead = haversine(position, first.s) * DETOUR_FACTOR;
    pending.forEach(({ s, i }, n) => {
      const distanceM = lead + (cum[i] - cum[first.i]) * DETOUR_FACTOR;
      etas.push({ stopId: s.id, distanceM, etaSeconds: distanceM / speedMps + n * DWELL_S, basis: 'direct' });
    });
  }
  return { etas, along };
}

// Progress may only advance as far as the bus could plausibly travel since the last evaluation,
// so one bad forward snap (parallel road, wrong leg of a loop) cannot mark later stops reached.
export function advance(previous: number | undefined, along: number | undefined, elapsedMs: number): number | undefined {
  if (along === undefined) return previous;
  if (previous === undefined) return along;
  if (along <= previous) return previous;
  return Math.min(along, previous + MAX_SPEED_MPS * Math.max(0, elapsedMs) / 1000 + ADVANCE_SLACK_M);
}

// True when the last three samples show the bus within NEAR_DIRECT_M of the stop and closing in
// on two consecutive steps. Two steps filter parked GPS jitter; a passed stop reads as moving away.
export function approaching(stop: LatLng, samples: Sample[]): boolean {
  if (samples.length < 3) return false;
  const [a, b, c] = [...samples].sort((x, y) => x.at - y.at).slice(-3).map(s => haversine(s, stop));
  return c <= NEAR_DIRECT_M && b < a - APPROACH_MIN_M && c < b - APPROACH_MIN_M;
}

// What the office is warned about on a running trip. Set wide on purpose: the route is straight lines
// between stops, not roads, and Indian traffic stops for minutes at a time.
// shortcut: no road geometry, so a long detour between far-apart stops can read as off route; use
// road matching if the pilot shows false alerts.
export const OFF_ROUTE_ALERT_M = 1000;
export const OFF_ROUTE_ALERT_MS = 120_000;
export const LONG_STOP_MS = 10 * 60_000;
export const LONG_STOP_RADIUS_M = 60;
export type TripAlert = { kind: 'off_route' | 'long_stop' | 'overspeed'; value: number };

export function tripAlerts(stops: Stop[], samples: Sample[], joined: boolean, speedLimitKmh: number): TripAlert[] {
  const s = [...samples].sort((x, y) => y.at - x.at); // newest first
  if (s.length < 2) return [];
  const alerts: TripAlert[] = [];
  // Every reading of the last two minutes is far from the route, after the bus had joined it.
  if (joined && stops.length > 1) {
    const recent = s.filter(p => p.at >= s[0].at - OFF_ROUTE_ALERT_MS - 15_000);
    const offsets = recent.map(p => locate(stops, p).offset);
    if (s[0].at - recent[recent.length - 1].at >= OFF_ROUTE_ALERT_MS - 15_000 && Math.min(...offsets) > OFF_ROUTE_ALERT_M) {
      alerts.push({ kind: 'off_route', value: Math.round(offsets[0]) });
    }
  }
  // Standing still, except at either end of the route, where the bus loads or waits for the trip to end.
  const moved = s.findIndex(p => haversine(p, s[0]) > LONG_STOP_RADIUS_M);
  const still = s[0].at - s[moved < 0 ? s.length - 1 : moved - 1].at;
  if (still >= LONG_STOP_MS && !(stops.length && [stops[0], stops[stops.length - 1]].some(end => haversine(end, s[0]) <= 150))) alerts.push({ kind: 'long_stop', value: Math.round(still / 60_000) });
  // Three legs in a row over the limit, each long enough that GPS jitter cannot make the speed.
  const legs: number[] = [];
  for (let i = 0, j = 1; j < s.length && legs.length < 3; j++) {
    const seconds = (s[i].at - s[j].at) / 1000;
    if (seconds < 8) continue;
    if (seconds > 60) break;
    legs.push(haversine(s[i], s[j]) / seconds * 3.6);
    i = j;
  }
  if (legs.length === 3 && Math.min(...legs) > speedLimitKmh + 5) alerts.push({ kind: 'overspeed', value: Math.round(Math.max(...legs)) });
  return alerts;
}

export type AlertCandidate = { stopId: string; etaSeconds: number | null; approaching: boolean };

// Stops some guardian may need alerting for now: route ETA within the longest lead time, or the
// geofence (which catches a wrong snap). Stale or missing location never produces candidates.
export function alertCandidates(stops: Stop[], samples: Sample[], etas: StopEta[], now: number): AlertCandidate[] {
  const latest = Math.max(...samples.map(s => s.at));
  if (!(now - latest <= ALERT_MAX_AGE_MS)) return [];
  const byId = new Map(etas.map(e => [e.stopId, e.etaSeconds]));
  return stops
    .map(s => ({ stopId: s.id, etaSeconds: byId.get(s.id) ?? null, approaching: approaching(s, samples) }))
    .filter(c => c.approaching || (c.etaSeconds !== null && c.etaSeconds <= MAX_LEAD_S));
}

// Due for guardians who chose this lead time. The geofence makes every lead due, so a wrong ETA
// still produces a (late) alert rather than none. Callers dedupe per (trip, stop, lead).
export const isDue = (c: AlertCandidate, leadMinutes: number) =>
  c.approaching || (c.etaSeconds !== null && c.etaSeconds <= leadMinutes * 60);
