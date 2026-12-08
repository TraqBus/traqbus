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
let registered: string | null = null;

export async function registerForPush(session: Session): Promise<PushState> {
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
    registered = data;
    return 'registered';
  } catch {
    return 'failed';
  }
}

// Call before signing out or switching accounts, so this phone stops getting the old account's alerts.
export async function unregisterPush(session: Session): Promise<void> {
  if (!registered) return;
  await api.removePushToken(session, registered).catch(() => {});
  registered = null;
}
