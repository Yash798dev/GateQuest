/** Read at call time so a missing provider simply disables its channel; nothing here is required to boot. */
const read = (name: string) => (process.env[name] || '').trim();

export function frontendUrl(): string {
  return (read('FRONTEND_URL') || read('CORS_ORIGIN').split(',')[0] || 'http://localhost:5173').trim().replace(/\/$/, '');
}
export const publicApiUrl = () => read('PUBLIC_API_URL').replace(/\/$/, '');
export const cronSecret = () => read('CRON_SECRET');

export function firebaseWebConfig() {
  const config = {
    apiKey: read('FIREBASE_API_KEY'),
    projectId: read('FIREBASE_PROJECT_ID'),
    messagingSenderId: read('FIREBASE_MESSAGING_SENDER_ID'),
    appId: read('FIREBASE_APP_ID'),
    vapidKey: read('FIREBASE_VAPID_KEY')
  };
  return Object.values(config).every(Boolean) ? config : null;
}

export function firebaseServiceAccount(): { clientEmail: string; privateKey: string; projectId: string } | null {
  const raw = read('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!raw) return null;
  try {
    const json = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
    if (!json.client_email || !json.private_key || !json.project_id) return null;
    return { clientEmail: json.client_email, privateKey: String(json.private_key).replace(/\\n/g, '\n'), projectId: json.project_id };
  } catch {
    return null;
  }
}

export function emailConfig() {
  const provider = read('EMAIL_PROVIDER').toLowerCase();
  const apiKey = read('EMAIL_API_KEY');
  const from = read('EMAIL_FROM');
  if (!['resend', 'sendgrid', 'brevo'].includes(provider) || !apiKey || !from) return null;
  return { provider: provider as 'resend' | 'sendgrid' | 'brevo', apiKey, from, replyTo: read('EMAIL_REPLY_TO') };
}
export const emailWebhookSecret = () => read('EMAIL_WEBHOOK_SECRET');
