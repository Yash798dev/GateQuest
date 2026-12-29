import crypto from 'crypto';
import { emailConfig } from './env';

/** Provider-independent email sending over HTTPS (Render blocks SMTP ports on free services). */
export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  /** Lets the provider drop a duplicate if a send is retried. */
  idempotencyKey: string;
}
export type EmailResult = { ok: true; id?: string } | { ok: false; retryable: boolean; error: string };
export type EmailSender = (email: OutgoingEmail) => Promise<EmailResult>;

let override: EmailSender | null = null;
export const setEmailSenderForTests = (sender: EmailSender | null) => {
  override = sender;
};
export const emailConfigured = () => Boolean(override) || Boolean(emailConfig());

function fromParts(from: string) {
  const match = /^(.*?)\s*<([^>]+)>$/.exec(from);
  return match ? { name: match[1].replace(/^"|"$/g, '') || undefined, email: match[2] } : { email: from };
}

const providerSender: EmailSender = async email => {
  const config = emailConfig();
  if (!config) return { ok: false, retryable: false, error: 'Email provider is not configured' };
  const resend = config.provider === 'resend';
  const body = resend
    ? { from: config.from, to: [email.to], subject: email.subject, html: email.html, text: email.text, headers: email.headers, ...(config.replyTo && { reply_to: config.replyTo }) }
    : {
        personalizations: [{ to: [{ email: email.to }] }],
        from: fromParts(config.from),
        ...(config.replyTo && { reply_to: { email: config.replyTo } }),
        subject: email.subject,
        content: [{ type: 'text/plain', value: email.text }, { type: 'text/html', value: email.html }],
        headers: email.headers,
        // Our own links already carry click references; provider rewriting would only hide the domain.
        tracking_settings: { click_tracking: { enable: false } }
      };
  try {
    const response = await fetch(resend ? 'https://api.resend.com/emails' : 'https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        ...(resend && { 'Idempotency-Key': email.idempotencyKey })
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000)
    });
    const text = await response.text();
    if (response.ok) {
      const id = resend ? (JSON.parse(text || '{}') as { id?: string }).id : response.headers.get('x-message-id') ?? undefined;
      return { ok: true, id };
    }
    return { ok: false, retryable: response.status >= 500 || response.status === 429, error: `HTTP ${response.status}: ${text.slice(0, 300)}` };
  } catch (error) {
    return { ok: false, retryable: true, error: (error as Error).message };
  }
};

export const sendEmail: EmailSender = email => (override ?? providerSender)(email);

export interface EmailEvent {
  messageId: string;
  type: 'delivered' | 'bounced' | 'complained' | 'opened' | 'clicked' | 'failed';
}

const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Resend (Svix) signature: HMAC-SHA256 over "id.timestamp.body". */
export function parseResendWebhook(raw: Buffer, headers: Record<string, string | undefined>, secret: string, nowMs = Date.now()): EmailEvent[] | null {
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signatures = headers['svix-signature'];
  if (!id || !timestamp || !signatures || !secret) return null;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > 300) return null;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${raw.toString('utf8')}`).digest('base64');
  if (!signatures.split(' ').some(part => safeEqual(part.split(',')[1] ?? '', expected))) return null;
  const event = JSON.parse(raw.toString('utf8')) as { type?: string; data?: { email_id?: string } };
  const types: Record<string, EmailEvent['type']> = {
    'email.delivered': 'delivered', 'email.bounced': 'bounced', 'email.complained': 'complained',
    'email.opened': 'opened', 'email.clicked': 'clicked', 'email.failed': 'failed'
  };
  const type = types[event.type ?? ''];
  return type && event.data?.email_id ? [{ type, messageId: event.data.email_id }] : [];
}

/** SendGrid signed event webhook: ECDSA over timestamp + body with the public key from their dashboard. */
export function parseSendgridWebhook(raw: Buffer, headers: Record<string, string | undefined>, publicKey: string): EmailEvent[] | null {
  const signature = headers['x-twilio-email-event-webhook-signature'];
  const timestamp = headers['x-twilio-email-event-webhook-timestamp'];
  if (!signature || !timestamp || !publicKey) return null;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    if (!crypto.verify('sha256', Buffer.concat([Buffer.from(timestamp), raw]), key, Buffer.from(signature, 'base64'))) return null;
  } catch {
    return null;
  }
  const types: Record<string, EmailEvent['type']> = {
    delivered: 'delivered', bounce: 'bounced', dropped: 'failed', spamreport: 'complained', open: 'opened', click: 'clicked'
  };
  const events = JSON.parse(raw.toString('utf8')) as Array<{ event?: string; sg_message_id?: string }>;
  return events.flatMap(e => {
    const type = types[e.event ?? ''];
    return type && e.sg_message_id ? [{ type, messageId: e.sg_message_id.split('.')[0] }] : [];
  });
}
