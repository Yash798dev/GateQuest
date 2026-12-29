// Browser push through Firebase Cloud Messaging. Firebase is loaded only when a token is actually needed.
import { api } from './api';

export interface PushConfig {
  apiKey: string;
  projectId: string;
  messagingSenderId: string;
  appId: string;
  vapidKey: string;
}

const TOKEN_KEY = 'gq-push-token';

export const pushSupported = () =>
  typeof window !== 'undefined' && window.isSecureContext && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

export const permissionState = (): NotificationPermission | 'unsupported' => (pushSupported() ? Notification.permission : 'unsupported');

export function storedPushToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function forgetPushToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}

/** Creates or refreshes this browser's token and links it to the signed-in account. */
export async function registerPushToken(config: PushConfig): Promise<boolean> {
  if (permissionState() !== 'granted') return false;
  const [{ initializeApp, getApps }, { getMessaging, getToken, isSupported }] = await Promise.all([import('firebase/app'), import('firebase/messaging')]);
  if (!(await isSupported())) return false;
  const app = getApps()[0] ?? initializeApp({ apiKey: config.apiKey, projectId: config.projectId, messagingSenderId: config.messagingSenderId, appId: config.appId });
  await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const registration = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), { vapidKey: config.vapidKey, serviceWorkerRegistration: registration });
  if (!token) return false;
  await api.post('/push/subscribe', { token });
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* ignore */ }
  return true;
}

export const reportPermission = (status: string, prompted = false) => api.post('/engagement/permission', { status, prompted }).catch(() => undefined);

/** Must be called straight from a click: browsers only show their permission box for a user gesture. */
export async function askForNotifications(config: PushConfig): Promise<NotificationPermission | 'unsupported'> {
  if (!pushSupported()) return 'unsupported';
  const result = await Notification.requestPermission();
  void reportPermission(result, true);
  if (result === 'granted') await registerPushToken(config);
  return result;
}
