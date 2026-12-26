import { createHash } from 'crypto';
import prisma from '../../config/database';
import config from '../../config/env';
import { now } from '../clock';
import { applyRefund, settleOrder } from './paymentService';
import { verifyWebhookSignature } from './signature';
import { recordSecurityEvent } from '../security/events';

export interface WebhookOutcome {
  httpStatus: number;
  body: Record<string, unknown>;
}

const PAYMENT_EVENTS = new Set(['payment.captured', 'payment.authorized', 'payment.failed', 'order.paid']);
const REFUND_EVENTS = new Set(['refund.processed', 'payment.refunded']);

/**
 * Razorpay webhook. Order of operations:
 *  1. verify HMAC over the RAW body with the webhook secret (reject otherwise);
 *  2. de-duplicate on the event id (unique constraint) so retries / duplicate delivery are harmless;
 *  3. never act on the payload's claims: re-fetch the payment from Razorpay (settleOrder) before activating.
 * Out-of-order delivery is safe because settleOrder always reads the current gateway state and PAID is terminal.
 */
export async function processRazorpayWebhook(rawBody: Buffer, headers: { signature?: string; eventId?: string }, meta: { ip?: string } = {}): Promise<WebhookOutcome> {
  if (!config.razorpay.webhookSecret) {
    return { httpStatus: 503, body: { error: 'Webhook secret is not configured' } };
  }
  if (!verifyWebhookSignature(rawBody, headers.signature, config.razorpay.webhookSecret)) {
    await recordSecurityEvent({ type: 'WEBHOOK_SIGNATURE_INVALID', ip: meta.ip, metadata: { bytes: rawBody.length }, dedupeKey: 'WEBHOOK_SIGNATURE_INVALID' });
    return { httpStatus: 400, body: { error: 'Invalid signature' } };
  }

  let event: any;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return { httpStatus: 400, body: { error: 'Malformed payload' } };
  }
  const eventType = String(event?.event ?? '');
  const eventId = (headers.eventId && headers.eventId.slice(0, 120)) || `body:${createHash('sha256').update(rawBody).digest('hex')}`;

  // Claim the event id. A concurrent duplicate hits the unique constraint.
  let claimed = false;
  try {
    await prisma.webhookEvent.create({ data: { razorpayEventId: eventId, eventType, processingStatus: 'RECEIVED', receivedAt: now() } });
    claimed = true;
  } catch (error) {
    if ((error as { code?: string }).code !== 'P2002') throw error;
  }
  if (!claimed) {
    const prior = await prisma.webhookEvent.findUnique({ where: { razorpayEventId: eventId } });
    if (prior?.processingStatus === 'FAILED') {
      // Razorpay is retrying an event that previously failed: take it over atomically.
      const taken = await prisma.webhookEvent.updateMany({ where: { id: prior.id, processingStatus: 'FAILED' }, data: { processingStatus: 'RECEIVED', error: null } });
      if (taken.count === 0) return { httpStatus: 200, body: { status: 'duplicate' } };
    } else {
      return { httpStatus: 200, body: { status: 'duplicate' } };
    }
  }

  try {
    const outcome = await dispatch(eventType, event);
    await prisma.webhookEvent.update({
      where: { razorpayEventId: eventId },
      data: { processingStatus: outcome === 'ignored' ? 'IGNORED' : 'PROCESSED', processedAt: now() }
    });
    return { httpStatus: 200, body: { status: outcome } };
  } catch (error) {
    await prisma.webhookEvent
      .update({ where: { razorpayEventId: eventId }, data: { processingStatus: 'FAILED', error: String((error as Error).message).slice(0, 300), processedAt: now() } })
      .catch(() => undefined);
    // 5xx makes Razorpay retry later (e.g. transient gateway outage).
    return { httpStatus: 500, body: { error: 'Processing failed, will retry' } };
  }
}

async function dispatch(eventType: string, event: any): Promise<'processed' | 'ignored'> {
  if (PAYMENT_EVENTS.has(eventType)) {
    const paymentEntity = event?.payload?.payment?.entity;
    const orderId: string | undefined = paymentEntity?.order_id ?? event?.payload?.order?.entity?.id;
    if (!orderId) return 'ignored';
    const ours = await prisma.payment.findUnique({ where: { razorpayOrderId: orderId }, select: { id: true } });
    if (!ours) return 'ignored'; // not an order this app created
    await settleOrder(orderId, { paymentIdHint: paymentEntity?.id, source: 'webhook' });
    return 'processed';
  }
  if (REFUND_EVENTS.has(eventType)) {
    const paymentId: string | undefined = event?.payload?.refund?.entity?.payment_id ?? event?.payload?.payment?.entity?.id;
    if (!paymentId) return 'ignored';
    return (await applyRefund(paymentId)) ? 'processed' : 'ignored';
  }
  return 'ignored';
}
