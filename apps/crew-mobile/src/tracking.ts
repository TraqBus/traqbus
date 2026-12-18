// Background tracking. Android runs this as a foreground service (persistent notification), so
// tracking continues with the screen off or the app in the background, which the web app cannot do.
import type { Lang } from '../../../packages/i18n/src/index.ts';
import { crewT } from '../../../packages/i18n/src/crew.ts';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { ApiError, tripOver } from '../../../packages/api-client/src/index.ts';
import { DurableCapture } from '../../../packages/capture/src/durable.ts';
import { api, crewSession } from './api.ts';
import { checkPanic } from './panicAlert.ts';
import { toPoints, type RawLocation } from './points.ts';
import { dropFixes, loadActiveTrip, loadSetting, saveActiveTrip, saveSetting, sqliteFixStore, type ActiveTrip } from './store.ts';

export const LOCATION_TASK = 'traqbus-trip-location';

// One capture per session for the whole JS process (task and UI share it), so its single
// in-flight drain really is single. Every read-modify-write of the queue or the active trip
// runs on one serial chain, so overlapping task runs cannot assign the same sequence.
const captures = new Map<string, DurableCapture>();
export function captureFor(trip: ActiveTrip): DurableCapture {
  let c = captures.get(trip.captureSession);
  if (!c) captures.set(trip.captureSession, (c = new DurableCapture(sqliteFixStore, trip.captureSession)));
  return c;
}
let chain: Promise<unknown> = Promise.resolve();
export function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = chain.then(work, work);
  chain = next.catch(() => {});
  return next;
}

// Upload everything queued, in order. Safe to call from the task and from the UI.
export async function flush(trip: ActiveTrip): Promise<'drained' | 'blocked'> {
  let over = false;
  const result = await serial(async () => {
    const session = crewSession(trip.school, trip.user);
    let unauthorized = false;
    const result = await captureFor(trip).drain(async fix => {
      try {
        await api.recordFix(session, trip.tripId, trip.captureSession, fix);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) unauthorized = true;
        if (tripOver(error)) over = true;
        throw error;
      }
    });
    // Re-read inside the chain: if the trip ended meanwhile, never write it back.
    const current = await loadActiveTrip();
    if (!current || current.captureSession !== trip.captureSession) return result;
    await saveActiveTrip({ ...current, authRequired: unauthorized, ...(result === 'drained' ? { lastSentAt: Date.now() } : {}) });
    return result;
  });
  if (over) await endedElsewhere(trip);
  return result;
}

const OFFICE_ENDED = 'officeEndedTrip';

// The trip was ended on the server (by the office): stop tracking, drop its queued fixes, clear
// it here, and leave a note for the screen. Not called inside serial (it takes the chain itself).
export async function endedElsewhere(trip: ActiveTrip): Promise<void> {
  await stopTracking().catch(() => {});
  await serial(async () => {
    await dropFixes(trip.captureSession);
    const current = await loadActiveTrip();
    if (current?.captureSession === trip.captureSession) await saveActiveTrip(null);
    await saveSetting(OFFICE_ENDED, trip.tripId);
  });
}

// True once after endedElsewhere, so the screen says why the trip is gone.
export async function takeOfficeEndedNote(): Promise<boolean> {
  const id = await loadSetting(OFFICE_ENDED);
  if (id) await saveSetting(OFFICE_ENDED, '');
  return !!id;
}

TaskManager.defineTask<{ locations: RawLocation[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const trip = await loadActiveTrip();
  if (!trip) {
    // No active trip (ended, or state cleared): stop rather than track silently.
    await Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => {});
    return;
  }
  await serial(async () => {
    const current = await loadActiveTrip();
    if (!current || current.captureSession !== trip.captureSession) return; // ended meanwhile
    const points = toPoints(data.locations, current.lastCapturedAt);
    const capture = captureFor(current);
    for (const point of points) await capture.capture(point);
    if (points.length) await saveActiveTrip({ ...current, lastCapturedAt: points.at(-1)!.capturedAt });
  });
  await flush(trip).catch(() => 'blocked');
  // Panic on this bus, with the screen off (ADR 0011). Never throws, and runs after the upload.
  await checkPanic(trip);
});

export type PermissionState = 'granted' | 'foreground-only' | 'denied';

export async function ensurePermissions(): Promise<PermissionState> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return 'denied';
  // Android 11+ grants background location only from Settings, after foreground is granted;
  // the caller explains why before we get here.
  const bg = await Location.requestBackgroundPermissionsAsync();
  return bg.status === 'granted' ? 'granted' : 'foreground-only';
}

// lang: the crew member's language, for the ongoing notification Android shows while tracking.
// The notification keeps the language the trip started in: restarting the service mid-trip to
// relabel it could stop tracking if the restart fails (permission revoked), which matters more.
// One start at a time: the screen can remount while a start is still in flight.
let starting: Promise<void> | null = null;
export function startTracking(lang: Lang = 'en'): Promise<void> {
  starting ??= startOnce(lang).finally(() => { starting = null; });
  return starting;
}

async function startOnce(lang: Lang): Promise<void> {
  const t = crewT(lang);
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    // Every 10 s, moving or not. A distance filter would stop the task while the bus stands
    // still, and the task is also what checks for a panic on this bus with the screen off.
    timeInterval: 10_000,
    distanceInterval: 0,
    deferredUpdatesInterval: 10_000,
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: t('notify.title'),
      notificationBody: t('notify.body'),
      killServiceOnDestroy: false,
    },
  });
}

export async function stopTracking(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
}
