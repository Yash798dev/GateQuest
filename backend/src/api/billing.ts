import express, { Request, Response } from 'express';
import prisma from '../config/database';
import config from '../config/env';
import { AuthRequest } from '../middleware/auth';
import { webhookLimiter } from '../middleware/rateLimits';
import { describeFeatureAccess, loadEntitlement } from '../services/access/entitlement';
import { getActivePlan, getTrialDays } from '../services/access/settings';
import { listDevices } from '../services/security/deviceAuth';
import { paymentsConfigured, PaymentsNotConfiguredError } from '../services/billing/gateway';
import { BillingError, createOrderForUser, paymentView, reconcileOrderForUser, verifyCheckout } from '../services/billing/paymentService';
import { processRazorpayWebhook } from '../services/billing/webhook';

function handleBillingError(res: Response, error: unknown, fallback: string) {
  if (error instanceof PaymentsNotConfiguredError) {
    return res.status(503).json({ error: error.message, code: 'PAYMENTS_NOT_CONFIGURED' });
  }
  if (error instanceof BillingError) {
    return res.status(error.status).json({ error: error.message, code: error.code, ...(error.extra ?? {}) });
  }
  console.error(fallback, (error as Error).message);
  return res.status(500).json({ error: fallback });
}

const planView = (plan: Awaited<ReturnType<typeof getActivePlan>>) => ({
  code: plan.code,
  name: plan.name,
  pricePaise: plan.pricePaise,
  currency: plan.currency,
  durationDays: plan.durationDays,
  isActive: plan.isActive
});

/** One call drives the dashboard banner, locked-feature UI, premium page and device summary. */
export const getBillingStatus = async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const [entitlement, plan, devices, latest, trialDays] = await Promise.all([
      loadEntitlement(user.id, user.isAdmin),
      getActivePlan(),
      listDevices(user.id),
      prisma.payment.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } }),
      getTrialDays()
    ]);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      entitlement,
      features: await describeFeatureAccess(entitlement),
      plan: planView(plan),
      trialDays,
      paymentsEnabled: paymentsConfigured(),
      renewalWindowDays: config.renewalWindowDays,
      devices: { used: devices.used, limit: devices.limit },
      latestPayment: latest ? paymentView(latest) : null,
      serverTime: new Date().toISOString()
    });
  } catch (error) {
    return handleBillingError(res, error, 'Failed to load subscription status');
  }
};

export const createOrder = async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    // Nothing from the request body is used: price, currency, duration and user come from the server.
    const { payment, reused } = await createOrderForUser({ id: user.id, isAdmin: user.isAdmin });
    const profile = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { fullName: true, email: true } });
    const plan = await getActivePlan();
    return res.status(reused ? 200 : 201).json({
      orderId: payment.razorpayOrderId,
      amountPaise: payment.amountPaise,
      currency: payment.currency,
      durationDays: payment.durationDays,
      keyId: config.razorpay.keyId || undefined,
      name: 'GateQuest',
      description: `${plan.name} · ${payment.durationDays} days`,
      prefill: { name: profile.fullName, email: profile.email },
      reused
    });
  } catch (error) {
    return handleBillingError(res, error, 'Failed to start checkout');
  }
};

export const verifyPayment = async (req: AuthRequest, res: Response) => {
  try {
    const result = await verifyCheckout(
      { id: req.userId! },
      { orderId: req.body?.razorpay_order_id, paymentId: req.body?.razorpay_payment_id, signature: req.body?.razorpay_signature },
      { ip: req.ip, userAgent: req.get('user-agent') || undefined }
    );
    const entitlement = await loadEntitlement(req.userId!, req.user!.isAdmin);
    return res.json({ status: result.status, alreadyProcessed: Boolean(result.alreadyProcessed), payment: paymentView(result.payment), entitlement });
  } catch (error) {
    return handleBillingError(res, error, 'Failed to verify payment');
  }
};

export const reconcileOrder = async (req: AuthRequest, res: Response) => {
  try {
    const result = await reconcileOrderForUser(req.userId!, req.params.orderId);
    const entitlement = await loadEntitlement(req.userId!, req.user!.isAdmin);
    return res.json({ status: result.status, payment: paymentView(result.payment), entitlement });
  } catch (error) {
    return handleBillingError(res, error, 'Failed to check payment status');
  }
};

export const listPayments = async (req: AuthRequest, res: Response) => {
  const payments = await prisma.payment.findMany({ where: { userId: req.userId! }, orderBy: { createdAt: 'desc' }, take: 50 });
  return res.json({ payments: payments.map(paymentView) });
};

/** Mounted with express.raw() BEFORE the JSON parser: the HMAC must be computed over the exact bytes. */
export const webhookRouter = express.Router();
webhookRouter.post('/razorpay', webhookLimiter, express.raw({ type: () => true, limit: '1mb' }), async (req: Request, res: Response) => {
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const outcome = await processRazorpayWebhook(
      raw,
      { signature: req.get('x-razorpay-signature') || undefined, eventId: req.get('x-razorpay-event-id') || undefined },
      { ip: req.ip }
    );
    return res.status(outcome.httpStatus).json(outcome.body);
  } catch (error) {
    console.error('Webhook error:', (error as Error).message);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});
