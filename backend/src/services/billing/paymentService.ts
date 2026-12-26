import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import prisma from '../../config/database';
import config from '../../config/env';
import { addDays, now } from '../clock';
import { getActivePlan } from '../access/settings';
import { loadEntitlement } from '../access/entitlement';
import { GatewayPayment, getGateway } from './gateway';
import { verifyCheckoutSignature } from './signature';
import { notifyUser, recordSecurityEvent, writeAudit } from '../security/events';

export class BillingError extends Error {
  constructor(public code: string, public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
    this.name = 'BillingError';
  }
}

type PaymentRow = Prisma.PaymentGetPayload<Record<string, never>>;

export const paymentView = (p: PaymentRow) => ({
  id: p.id,
  orderId: p.razorpayOrderId,
  paymentId: p.razorpayPaymentId,
  amountPaise: p.amountPaise,
  currency: p.currency,
  durationDays: p.durationDays,
  status: p.status,
  method: p.method,
  failureReason: p.failureReason,
  createdAt: p.createdAt.toISOString(),
  verifiedAt: p.verifiedAt?.toISOString() ?? null,
  premiumFrom: p.premiumFrom?.toISOString() ?? null,
  premiumUntil: p.premiumUntil?.toISOString() ?? null
});

/** Pure helper: renewals extend from the current expiry, never shorten access. */
export function computePremiumWindow(currentExpiry: Date | null, at: Date, durationDays: number): { from: Date; until: Date; renewal: boolean } {
  const renewal = Boolean(currentExpiry && currentExpiry > at);
  const from = renewal ? currentExpiry! : at;
  return { from, until: addDays(from, durationDays), renewal };
}

const REUSE_WINDOW_MINUTES = 30;

export async function createOrderForUser(user: { id: string; isAdmin: boolean }) {
  const gateway = getGateway(); // throws PaymentsNotConfiguredError when keys are missing
  const plan = await getActivePlan();
  if (!plan.isActive) throw new BillingError('PLAN_UNAVAILABLE', 409, 'Premium is not available for purchase right now.');

  const entitlement = await loadEntitlement(user.id, false);
  if (entitlement.premium.active) {
    const windowSeconds = config.renewalWindowDays * 86400;
    if (entitlement.premium.secondsRemaining > windowSeconds) {
      throw new BillingError('ALREADY_PREMIUM', 409, 'You already have an active Premium plan.', {
        premiumExpiresAt: entitlement.premium.expiresAt,
        renewalOpensInDays: Math.ceil((entitlement.premium.secondsRemaining - windowSeconds) / 86400)
      });
    }
  }

  return prisma.$transaction(
    async tx => {
      // Serialise concurrent "Upgrade" clicks for the same account.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'order:' + user.id}))`;

      // A payment that is still being confirmed must not be paid a second time.
      const inFlight = await tx.payment.findFirst({
        where: { userId: user.id, status: 'PENDING_VERIFICATION', createdAt: { gte: new Date(now().getTime() - REUSE_WINDOW_MINUTES * 60_000) } },
        orderBy: { createdAt: 'desc' }
      });
      if (inFlight) {
        throw new BillingError('PAYMENT_PENDING', 409, 'A payment is still being confirmed. Please wait for it to finish before paying again.', { orderId: inFlight.razorpayOrderId });
      }

      const reusable = await tx.payment.findFirst({
        where: {
          userId: user.id,
          status: { in: ['CREATED', 'FAILED'] },
          planId: plan.id,
          amountPaise: plan.pricePaise,
          currency: plan.currency,
          durationDays: plan.durationDays,
          createdAt: { gte: new Date(now().getTime() - REUSE_WINDOW_MINUTES * 60_000) }
        },
        orderBy: { createdAt: 'desc' }
      });
      if (reusable) return { payment: reusable, reused: true };

      const receipt = `gq_${randomUUID().replace(/-/g, '').slice(0, 30)}`;
      const order = await gateway.createOrder({
        amountPaise: plan.pricePaise,
        currency: plan.currency,
        receipt,
        notes: { gq_user: user.id, gq_plan: plan.code }
      });
      if (order.amount !== plan.pricePaise || order.currency !== plan.currency) {
        throw new BillingError('GATEWAY_MISMATCH', 502, 'Payment provider returned an unexpected order. Please try again.');
      }
      const sub = await tx.userSubscription.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id } });
      const payment = await tx.payment.create({
        data: {
          userId: user.id,
          subscriptionId: sub.id,
          planId: plan.id,
          receipt,
          razorpayOrderId: order.id,
          amountPaise: plan.pricePaise,
          currency: plan.currency,
          durationDays: plan.durationDays,
          status: 'CREATED',
          createdAt: now()
        }
      });
      return { payment, reused: false };
    },
    { timeout: 25_000, maxWait: 10_000 }
  );
}

export type SettleStatus = 'PAID' | 'PENDING' | 'FAILED' | 'CREATED' | 'EXPIRED' | 'REFUNDED' | 'MISMATCH';

export interface SettleResult {
  status: SettleStatus;
  alreadyProcessed?: boolean;
  payment: PaymentRow;
}

const pickPayment = (candidates: GatewayPayment[]): GatewayPayment | null => {
  const rank = (p: GatewayPayment) => (p.status === 'captured' ? 3 : p.status === 'authorized' ? 2 : p.status === 'created' ? 1 : 0);
  return [...candidates].sort((a, b) => rank(b) - rank(a))[0] ?? null;
};

/**
 * THE only code path that grants premium. Idempotent and race-safe:
 *  - the payment state is fetched from Razorpay with our server-side secret (never trusted from the client/webhook body),
 *  - amount, currency and order id are compared with what WE stored when the order was created,
 *  - activation happens in one transaction under a row lock; PAID is terminal, so duplicates cannot double-activate.
 */
export async function settleOrder(orderId: string, opts: { paymentIdHint?: string; source: 'client' | 'webhook' | 'reconcile' | 'admin' }): Promise<SettleResult> {
  const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: orderId } });
  if (!payment) throw new BillingError('ORDER_NOT_FOUND', 404, 'Order not found');
  if (payment.status === 'PAID' || payment.status === 'REFUNDED') {
    return { status: payment.status, alreadyProcessed: true, payment };
  }

  const gateway = getGateway();
  let candidates: GatewayPayment[];
  if (opts.paymentIdHint) {
    const fetched = await gateway.fetchPayment(opts.paymentIdHint);
    if (fetched.order_id !== orderId) {
      await recordSecurityEvent({
        type: 'PAYMENT_MISMATCH',
        userId: payment.userId,
        metadata: { reason: 'payment_belongs_to_different_order', orderId, source: opts.source }
      });
      return { status: 'MISMATCH', payment };
    }
    candidates = [fetched];
  } else {
    candidates = await gateway.fetchOrderPayments(orderId);
  }

  let chosen = pickPayment(candidates);
  if (!chosen) return { status: payment.status === 'CREATED' ? 'CREATED' : 'PENDING', payment };

  if (chosen.status === 'authorized') {
    // Auto-capture is normally enabled in the dashboard; capture explicitly otherwise.
    if (chosen.amount === payment.amountPaise && chosen.currency === payment.currency) {
      chosen = await gateway.capturePayment(chosen.id, payment.amountPaise, payment.currency);
    }
  }

  if (chosen.status === 'captured') {
    if (chosen.amount !== payment.amountPaise || chosen.currency !== payment.currency) {
      await recordSecurityEvent({
        type: 'PAYMENT_MISMATCH',
        userId: payment.userId,
        metadata: { reason: 'amount_or_currency_mismatch', orderId, expected: { amount: payment.amountPaise, currency: payment.currency }, got: { amount: chosen.amount, currency: chosen.currency } }
      });
      return { status: 'MISMATCH', payment };
    }
    return activate(payment.id, chosen);
  }

  if (chosen.status === 'failed') {
    const updated = await prisma.payment.updateMany({
      where: { id: payment.id, status: { in: ['CREATED', 'PENDING_VERIFICATION', 'FAILED'] } },
      data: { status: 'FAILED', failureReason: (chosen.error_description ?? 'Payment failed').slice(0, 300), method: chosen.method ?? null }
    });
    const fresh = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    return { status: fresh.status === 'PAID' ? 'PAID' : 'FAILED', alreadyProcessed: updated.count === 0, payment: fresh };
  }

  await prisma.payment.updateMany({ where: { id: payment.id, status: { in: ['CREATED', 'FAILED'] } }, data: { status: 'PENDING_VERIFICATION' } });
  return { status: 'PENDING', payment: await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }) };
}

async function activate(paymentRowId: string, gatewayPayment: GatewayPayment): Promise<SettleResult> {
  try {
    return await prisma.$transaction(
      async tx => {
        // Lock the payment: a webhook and a browser callback arriving together are serialised here.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM payments WHERE id = ${paymentRowId} FOR UPDATE`;
        if (locked.length === 0) throw new BillingError('ORDER_NOT_FOUND', 404, 'Order not found');
        const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentRowId } });
        if (payment.status === 'PAID' || payment.status === 'REFUNDED') {
          return { status: payment.status as SettleStatus, alreadyProcessed: true, payment };
        }

        await tx.$queryRaw`SELECT id FROM users WHERE id = ${payment.userId} FOR UPDATE`;
        const at = now();
        const sub = await tx.userSubscription.upsert({ where: { userId: payment.userId }, update: {}, create: { userId: payment.userId } });
        const window = computePremiumWindow(sub.premiumExpiresAt, at, payment.durationDays);

        await tx.userSubscription.update({
          where: { id: sub.id },
          data: {
            planId: payment.planId,
            premiumStartedAt: window.renewal && sub.premiumStartedAt ? sub.premiumStartedAt : at,
            premiumExpiresAt: window.until
          }
        });
        const updated = await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'PAID',
            razorpayPaymentId: gatewayPayment.id,
            method: gatewayPayment.method ?? null,
            failureReason: null,
            verifiedAt: at,
            activatedAt: at,
            premiumFrom: window.from,
            premiumUntil: window.until,
            subscriptionId: sub.id
          }
        });
        await writeAudit(
          {
            targetUserId: payment.userId,
            action: 'PAYMENT_ACTIVATED_PREMIUM',
            resourceType: 'payment',
            resourceId: payment.id,
            metadata: { orderId: payment.razorpayOrderId, amountPaise: payment.amountPaise, renewal: window.renewal, premiumUntil: window.until.toISOString() }
          },
          tx
        );
        return { status: 'PAID' as SettleStatus, payment: updated };
      },
      { timeout: 20_000, maxWait: 10_000 }
    ).then(async result => {
      if (!result.alreadyProcessed) {
        await notifyUser(
          result.payment.userId,
          'PREMIUM_ACTIVATED',
          'GateQuest Premium is active',
          `Thank you! Premium is active until ${result.payment.premiumUntil?.toISOString().slice(0, 10)}.`
        );
      }
      return result;
    });
  } catch (error) {
    // The same Razorpay payment id can never be attached to two orders (unique constraint).
    if ((error as { code?: string }).code === 'P2002') {
      await recordSecurityEvent({ type: 'PAYMENT_MISMATCH', metadata: { reason: 'payment_id_already_used', paymentId: gatewayPayment.id } });
      const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentRowId } });
      return { status: 'MISMATCH', payment };
    }
    throw error;
  }
}

/** Browser reported success: verify the HMAC signature, then verify with Razorpay before activating. */
export async function verifyCheckout(user: { id: string }, input: { orderId: unknown; paymentId: unknown; signature: unknown }, meta: { ip?: string; userAgent?: string } = {}) {
  const orderId = typeof input.orderId === 'string' ? input.orderId : '';
  const paymentId = typeof input.paymentId === 'string' ? input.paymentId : '';
  if (!orderId || !paymentId || typeof input.signature !== 'string') {
    throw new BillingError('INVALID_REQUEST', 400, 'Order id, payment id and signature are required');
  }

  const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: orderId } });
  if (!payment || payment.userId !== user.id) {
    if (payment) {
      await recordSecurityEvent({ type: 'PAYMENT_MISMATCH', userId: user.id, ip: meta.ip, userAgent: meta.userAgent, metadata: { reason: 'cross_account_order', orderId } });
    }
    throw new BillingError('ORDER_NOT_FOUND', 404, 'Order not found');
  }

  if (!verifyCheckoutSignature(orderId, paymentId, input.signature, config.razorpay.keySecret)) {
    await recordSecurityEvent({ type: 'PAYMENT_SIGNATURE_INVALID', userId: user.id, ip: meta.ip, userAgent: meta.userAgent, metadata: { orderId } });
    throw new BillingError('INVALID_SIGNATURE', 400, 'Payment signature could not be verified. If money was deducted it will be reconciled automatically.');
  }

  return settleOrder(orderId, { paymentIdHint: paymentId, source: 'client' });
}

/** Safety net for "paid, then closed the browser": ask Razorpay what actually happened. */
export async function reconcileOrderForUser(userId: string, orderId: string) {
  const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: orderId } });
  if (!payment || payment.userId !== userId) throw new BillingError('ORDER_NOT_FOUND', 404, 'Order not found');
  return settleOrder(orderId, { source: 'reconcile' });
}

const MAX_PENDING_AGE_HOURS = 48;
const EXPIRE_AFTER_HOURS = 24;

/** Periodic sweep (also callable by admins). Returns counts for monitoring. */
export async function reconcilePendingPayments(limit = 50): Promise<{ checked: number; paid: number; expired: number; errors: number }> {
  const at = now();
  const open = await prisma.payment.findMany({
    where: {
      status: { in: ['CREATED', 'PENDING_VERIFICATION', 'FAILED'] },
      createdAt: { lte: new Date(at.getTime() - 2 * 60_000), gte: new Date(at.getTime() - MAX_PENDING_AGE_HOURS * 3_600_000) }
    },
    orderBy: { createdAt: 'asc' },
    take: limit
  });
  const out = { checked: 0, paid: 0, expired: 0, errors: 0 };
  for (const p of open) {
    out.checked += 1;
    try {
      const res = await settleOrder(p.razorpayOrderId, { source: 'reconcile' });
      if (res.status === 'PAID' && !res.alreadyProcessed) out.paid += 1;
      else if (res.status !== 'PAID' && at.getTime() - p.createdAt.getTime() > EXPIRE_AFTER_HOURS * 3_600_000) {
        const r = await prisma.payment.updateMany({ where: { id: p.id, status: { in: ['CREATED', 'FAILED'] } }, data: { status: 'EXPIRED' } });
        out.expired += r.count;
      }
    } catch (error) {
      out.errors += 1;
      console.error('Reconcile failed for order', p.razorpayOrderId, (error as Error).message);
    }
  }
  return out;
}

/** Refund received: withdraw the days that payment bought. */
export async function applyRefund(razorpayPaymentId: string): Promise<boolean> {
  return prisma.$transaction(async tx => {
    const payment = await tx.payment.findUnique({ where: { razorpayPaymentId } });
    if (!payment || payment.status !== 'PAID') return false;
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${payment.userId} FOR UPDATE`;
    const sub = await tx.userSubscription.findUnique({ where: { userId: payment.userId } });
    if (sub?.premiumExpiresAt) {
      const reduced = addDays(sub.premiumExpiresAt, -payment.durationDays);
      await tx.userSubscription.update({ where: { id: sub.id }, data: { premiumExpiresAt: reduced > now() ? reduced : now() } });
    }
    await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUNDED' } });
    await writeAudit({ targetUserId: payment.userId, action: 'PAYMENT_REFUNDED_PREMIUM_REDUCED', resourceType: 'payment', resourceId: payment.id }, tx);
    return true;
  });
}
