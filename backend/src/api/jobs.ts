import crypto from 'crypto';
import { Request, Response } from 'express';
import prisma from '../config/database';
import { now } from '../services/clock';
import { runTick } from '../services/engagement/jobs';
import { cronSecret, emailConfig, emailWebhookSecret } from '../services/engagement/env';
import { parseBrevoWebhook, parseResendWebhook, parseSendgridWebhook } from '../services/engagement/email';

/** Called by an external scheduler, which also wakes a sleeping free-plan server. */
export async function tickHandler(req: Request, res: Response) {
  const secret = cronSecret();
  const given = String(req.get('x-cron-secret') ?? '');
  // Short secrets are refused outright: this endpoint starts bulk sending.
  if (secret.length < 16) return res.status(503).json({ error: 'CRON_SECRET is not configured (16+ characters)' });
  if (given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
    return res.status(401).json({ error: 'Invalid cron secret' });
  }
  return res.json(await runTick());
}

export async function emailWebhookHandler(req: Request, res: Response) {
  const provider = emailConfig()?.provider ?? (process.env.EMAIL_PROVIDER || '').toLowerCase();
  const headers = req.headers as Record<string, string | undefined>;
  const given = String(req.query.secret ?? '') || String(headers.authorization ?? '').replace(/^Bearer /i, '');
  const events = provider === 'brevo'
    ? parseBrevoWebhook(req.body, given, emailWebhookSecret())
    : provider === 'sendgrid'
      ? parseSendgridWebhook(req.body, headers, emailWebhookSecret())
      : parseResendWebhook(req.body, headers, emailWebhookSecret());
  if (!events) return res.status(401).json({ error: 'Invalid signature' });

  for (const event of events) {
    const delivery = await prisma.delivery.findFirst({ where: { providerMessageId: event.messageId, channel: 'email' } });
    if (!delivery) continue;
    const at = now();
    // Events arrive in any order: a bounce or complaint is final, "delivered" never overwrites it.
    if (event.type === 'delivered') {
      await prisma.delivery.updateMany({ where: { id: delivery.id, status: 'sent' }, data: { status: 'delivered', deliveredAt: at } });
    } else if (event.type === 'opened') {
      await prisma.delivery.updateMany({ where: { id: delivery.id, openedAt: null }, data: { openedAt: at } });
    } else if (event.type === 'clicked') {
      await prisma.delivery.updateMany({ where: { id: delivery.id, clickedAt: null }, data: { clickedAt: at } });
    } else if (event.type === 'unsubscribed') {
      const data = { emailEnabled: false, unsubscribedAt: at };
      await prisma.notificationPreference.upsert({ where: { userId: delivery.userId }, create: { userId: delivery.userId, ...data }, update: data });
    } else if (event.type === 'failed') {
      await prisma.delivery.update({ where: { id: delivery.id }, data: { status: 'failed', error: 'Dropped by the email provider' } });
    } else {
      await prisma.delivery.update({ where: { id: delivery.id }, data: { status: event.type === 'bounced' ? 'bounced' : 'complained' } });
      // Stop writing to an address that bounces or reports us.
      const data = { emailEnabled: false, unsubscribedAt: at };
      await prisma.notificationPreference.upsert({ where: { userId: delivery.userId }, create: { userId: delivery.userId, ...data }, update: data });
    }
  }
  return res.json({ received: events.length });
}
