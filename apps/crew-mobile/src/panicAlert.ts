// Panic on this bus (ADR 0011), with the screen off. The background location task calls
// checkPanic after each upload (at most every 15 s); a new incident posts a high-priority
// notification on its own channel, which vibrates and shows on the lock screen. The banner on the
// trip screen shares the same "already alerted" set, so one incident alerts once.
import * as Notifications from 'expo-notifications';
import { isLang, type Lang } from '../../../packages/i18n/src/index.ts';
import { crewT } from '../../../packages/i18n/src/crew.ts';
import type { CrewIncident } from '../../../packages/api-client/src/index.ts';
import { api, crewSession } from './api.ts';
import { loadSetting, type ActiveTrip } from './store.ts';

export const PANIC_POLL_MS = 15_000;
const CHANNEL = 'panic';
export const alerted = new Set<string>();
let lastCheck = 0;
let channelReady: Promise<unknown> | null = null;

// Shown while the app is open too: the banner and the notification together are fine.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

function channel(lang: Lang) {
  channelReady ??= Notifications.setNotificationChannelAsync(CHANNEL, {
    name: crewT(lang)('panic.channel'),
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 800, 300, 800, 300, 800],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    sound: 'default',
  }).catch(() => { channelReady = null; });
  return channelReady;
}

// Asked when a trip starts. Refusal is allowed: the trip screen banner still works.
export async function askNotificationPermission(lang: Lang): Promise<void> {
  await channel(lang);
  await Notifications.requestPermissionsAsync().catch(() => {});
}

// New incidents in the list are alerted once; returns the list for the banner.
export async function notifyNew(list: CrewIncident[], lang: Lang): Promise<void> {
  const fresh = list.filter(i => !alerted.has(i.id));
  for (const i of fresh) alerted.add(i.id);
  if (!fresh.length) return;
  const t = crewT(lang);
  await channel(lang);
  await Notifications.scheduleNotificationAsync({
    content: { title: t('panic.title'), body: t('panic.body'), sound: 'default', priority: Notifications.AndroidNotificationPriority.MAX },
    trigger: { channelId: CHANNEL },
  });
}

// From the background task. Never throws: tracking must not depend on this.
export async function checkPanic(trip: ActiveTrip, now = Date.now()): Promise<void> {
  if (now - lastCheck < PANIC_POLL_MS) return;
  lastCheck = now;
  try {
    const saved = await loadSetting('lang');
    const lang: Lang = isLang(saved) ? saved : 'en';
    // A stalled network must not hold the location task: give up after 8 s, retry next time.
    const list = await Promise.race([
      api.crewIncidents(crewSession(trip.school, trip.user)),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8_000)),
    ]);
    await notifyNew(list, lang);
  } catch {
    // Offline or signed out: the next check retries.
  }
}
