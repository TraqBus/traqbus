import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { Session } from '../../../packages/api-client/src/index.ts';
import { api } from './api.ts';

// Show alerts while the app is open too: a parent watching the map still wants "bus started".
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export type PushState = 'registered' | 'denied' | 'unsupported' | 'unconfigured' | 'failed';

// Registration and removal run on one chain, so an account switch always removes the old
// user's token before the new user registers, and never races with it. Production must call
// unregisterPush while the old session's credentials are still valid (before signing out).
let chain: Promise<unknown> = Promise.resolve();
let registered: { token: string; session: Session } | null = null;
const serial = <T,>(work: () => Promise<T>): Promise<T> => {
  const next = chain.then(work, work);
  chain = next.catch(() => {});
  return next;
};

export function registerForPush(session: Session): Promise<PushState> {
  return serial(async () => {
    if (!Device.isDevice) return 'unsupported'; // emulators cannot receive Expo pushes
    if (Platform.OS === 'android') {
      // Expo push uses the "default" channel unless told otherwise; make it heads-up.
      await Notifications.setNotificationChannelAsync('default', { name: 'Bus updates', importance: Notifications.AndroidImportance.HIGH });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return 'denied';
    // An EAS project id is required to mint Expo push tokens (set by `eas init`).
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return 'unconfigured';
    try {
      const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
      await api.registerPushToken(session, data, Platform.OS === 'ios' ? 'ios' : 'android');
      registered = { token: data, session };
      return 'registered';
    } catch {
      return 'failed';
    }
  });
}

// false when the server could not be told (offline): the token is kept so a retry can remove it,
// since otherwise this phone keeps getting the old parent's alerts after sign-out.
export function unregisterPush(): Promise<boolean> {
  return serial(async () => {
    const current = registered;
    if (!current) return true;
    try { await api.removePushToken(current.session, current.token); } catch { return false; }
    if (registered === current) registered = null;
    return true;
  });
}
