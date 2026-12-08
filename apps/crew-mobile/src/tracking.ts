// Background tracking. Android runs this as a foreground service (persistent notification), so
// tracking continues with the screen off or the app in the background, which the web app cannot do.
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { DurableCapture } from '../../../packages/capture/src/durable.ts';
import { api, crewSession } from './api.ts';
import { toPoints, type RawLocation } from './points.ts';
import { loadActiveTrip, saveActiveTrip, sqliteFixStore, type ActiveTrip } from './store.ts';

export const LOCATION_TASK = 'traqbus-trip-location';

export function captureFor(trip: ActiveTrip): DurableCapture {
  return new DurableCapture(sqliteFixStore, trip.captureSession);
}

// Upload everything queued, in order. Safe to call from the task and from the UI.
export async function flush(trip: ActiveTrip): Promise<'drained' | 'blocked'> {
  const session = crewSession(trip.school, trip.user);
  const result = await captureFor(trip).drain(fix => api.recordFix(session, trip.tripId, trip.captureSession, fix).then(() => undefined));
  if (result === 'drained') await saveActiveTrip({ ...((await loadActiveTrip()) ?? trip), lastSentAt: Date.now() });
  return result;
}

TaskManager.defineTask<{ locations: RawLocation[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const trip = await loadActiveTrip();
  if (!trip) {
    // No active trip (ended, or state cleared): stop rather than track silently.
    await Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => {});
    return;
  }
  const points = toPoints(data.locations, trip.lastCapturedAt);
  const capture = captureFor(trip);
  for (const point of points) await capture.capture(point);
  if (points.length) await saveActiveTrip({ ...trip, lastCapturedAt: points.at(-1)!.capturedAt });
  await flush((await loadActiveTrip()) ?? trip).catch(() => 'blocked');
});

export type PermissionState = 'granted' | 'foreground-only' | 'denied';

export async function ensurePermissions(): Promise<PermissionState> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return 'denied';
  const bg = await Location.requestBackgroundPermissionsAsync();
  return bg.status === 'granted' ? 'granted' : 'foreground-only';
}

export async function startTracking(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: 5000,
    distanceInterval: 10,
    deferredUpdatesInterval: 5000,
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Trip in progress',
      notificationBody: 'Sharing the bus location with parents until you end the trip.',
      killServiceOnDestroy: false,
    },
  });
}

export async function stopTracking(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
}
