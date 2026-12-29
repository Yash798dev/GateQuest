import jwt from 'jsonwebtoken';
import { firebaseServiceAccount, firebaseWebConfig } from './env';

/** FCM HTTP v1 without the Admin SDK: a service-account JWT is exchanged for a short-lived access token. */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}
export type PushResult = { ok: true; id?: string } | { ok: false; invalidToken: boolean; retryable: boolean; error: string };
export type PushSender = (token: string, message: PushMessage) => Promise<PushResult>;

let override: PushSender | null = null;
let cachedAccess: { token: string; expiresAt: number } | null = null;

export const setPushSenderForTests = (sender: PushSender | null) => {
  override = sender;
};
export const pushConfigured = () => Boolean(override) || Boolean(firebaseServiceAccount() && firebaseWebConfig());

async function accessToken(): Promise<string> {
  if (cachedAccess && cachedAccess.expiresAt > Date.now() + 60_000) return cachedAccess.token;
  const account = firebaseServiceAccount()!;
  const assertion = jwt.sign({ scope: 'https://www.googleapis.com/auth/firebase.messaging' }, account.privateKey, {
    algorithm: 'RS256',
    issuer: account.clientEmail,
    audience: 'https://oauth2.googleapis.com/token',
    expiresIn: 3600
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(10_000)
  });
  const data = (await response.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!response.ok || !data.access_token) throw new Error(`Firebase sign-in failed: ${data.error_description ?? response.status}`);
  cachedAccess = { token: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return data.access_token;
}

const fcmSender: PushSender = async (token, message) => {
  try {
    const account = firebaseServiceAccount()!;
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.projectId)}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      // Data-only: our service worker draws the notification, so it behaves the same in every browser.
      body: JSON.stringify({ message: { token, data: { ...message }, webpush: { headers: { TTL: '43200', Urgency: 'normal' } } } }),
      signal: AbortSignal.timeout(10_000)
    });
    const data = (await response.json().catch(() => ({}))) as { name?: string; error?: { message?: string; details?: Array<{ errorCode?: string }> } };
    if (response.ok) return { ok: true, id: data.name };
    const code = data.error?.details?.find(d => d.errorCode)?.errorCode;
    const invalidToken = response.status === 404 || code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH' ||
      (response.status === 400 && /registration token/i.test(data.error?.message ?? ''));
    return { ok: false, invalidToken, retryable: response.status >= 500 || response.status === 429, error: data.error?.message ?? `HTTP ${response.status}` };
  } catch (error) {
    return { ok: false, invalidToken: false, retryable: true, error: (error as Error).message };
  }
};

export const sendPush: PushSender = (token, message) => (override ?? fcmSender)(token, message);
