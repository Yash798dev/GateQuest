import { Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/database';
import config from '../config/env';
import { AuthRequest } from '../middleware/auth';
import { now } from '../services/clock';
import { invalidateFeatureCache, getFeatures } from '../services/access/featureRegistry';
import { getActivePlan, getTrialDays, invalidateSettingsCache, setTrialDays } from '../services/access/settings';
import { paymentsConfigured } from '../services/billing/gateway';
import { BillingError, paymentView, reconcilePendingPayments, settleOrder } from '../services/billing/paymentService';
import { writeAudit } from '../services/security/events';

const needConfirm = (req: AuthRequest, res: Response): boolean => {
  if (req.body?.confirm !== true) {
    res.status(400).json({ error: 'Confirmation is required for this change.', code: 'CONFIRMATION_REQUIRED' });
    return false;
  }
  return true;
};

function paging(req: AuthRequest) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
  const page = Math.max(Number(req.query.page) || 1, 1);
  return { take: limit, skip: (page - 1) * limit, page, limit };
}

export const getBillingOverview = async (_req: AuthRequest, res: Response) => {
  const at = now();
  const [trialActive, premiumActive, trialExpired, paidAgg, pending, trialDenied, plan, trialDays] = await Promise.all([
    prisma.userSubscription.count({ where: { trialEndsAt: { gt: at }, OR: [{ premiumExpiresAt: null }, { premiumExpiresAt: { lte: at } }] } }),
    prisma.userSubscription.count({ where: { premiumExpiresAt: { gt: at } } }),
    prisma.userSubscription.count({ where: { trialEndsAt: { lte: at }, OR: [{ premiumExpiresAt: null }, { premiumExpiresAt: { lte: at } }] } }),
    prisma.payment.aggregate({ where: { status: 'PAID' }, _sum: { amountPaise: true }, _count: { _all: true } }),
    prisma.payment.count({ where: { status: { in: ['CREATED', 'PENDING_VERIFICATION'] } } }),
    prisma.userSubscription.count({ where: { trialDeniedReason: { not: null } } }),
    getActivePlan(),
    getTrialDays()
  ]);
  return res.json({
    trialActive,
    premiumActive,
    trialExpired,
    trialDenied,
    paidPayments: paidAgg._count._all,
    revenuePaise: paidAgg._sum.amountPaise ?? 0,
    pendingPayments: pending,
    plan,
    trialDays,
    razorpay: { configured: paymentsConfigured(), mode: config.razorpay.mode, webhookSecretSet: Boolean(config.razorpay.webhookSecret) }
  });
};

export const listSubscriptions = async (req: AuthRequest, res: Response) => {
  const { take, skip, page, limit } = paging(req);
  const at = now();
  const filter = String(req.query.filter ?? 'all');
  const where: Prisma.UserSubscriptionWhereInput = {};
  if (filter === 'trial') where.trialEndsAt = { gt: at };
  else if (filter === 'premium') where.premiumExpiresAt = { gt: at };
  else if (filter === 'expired') {
    where.AND = [{ OR: [{ premiumExpiresAt: null }, { premiumExpiresAt: { lte: at } }] }, { OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: at } }] }];
  }
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    where.user = { email: { contains: req.query.search.trim(), mode: 'insensitive' } };
  }
  const [rows, total] = await Promise.all([
    prisma.userSubscription.findMany({ where, orderBy: { updatedAt: 'desc' }, take, skip, include: { user: { select: { id: true, email: true, fullName: true } } } }),
    prisma.userSubscription.count({ where })
  ]);
  return res.json({
    subscriptions: rows.map(r => ({
      userId: r.userId,
      email: r.user.email,
      fullName: r.user.fullName,
      trialStartedAt: r.trialStartedAt,
      trialEndsAt: r.trialEndsAt,
      trialDeniedReason: r.trialDeniedReason,
      premiumStartedAt: r.premiumStartedAt,
      premiumExpiresAt: r.premiumExpiresAt,
      tier: r.premiumExpiresAt && r.premiumExpiresAt > at ? 'PREMIUM' : r.trialEndsAt && r.trialEndsAt > at ? 'TRIAL' : 'FREE'
    })),
    total,
    page,
    limit
  });
};

export const listAllPayments = async (req: AuthRequest, res: Response) => {
  const { take, skip, page, limit } = paging(req);
  const where: Prisma.PaymentWhereInput = {};
  if (typeof req.query.status === 'string' && req.query.status) where.status = req.query.status as never;
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    const q = req.query.search.trim();
    where.OR = [{ razorpayOrderId: { contains: q } }, { razorpayPaymentId: { contains: q } }, { user: { email: { contains: q, mode: 'insensitive' } } }];
  }
  const [rows, total] = await Promise.all([
    prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip, include: { user: { select: { email: true } } } }),
    prisma.payment.count({ where })
  ]);
  return res.json({ payments: rows.map(p => ({ ...paymentView(p), email: p.user.email })), total, page, limit });
};

export const reconcilePayment = async (req: AuthRequest, res: Response) => {
  try {
    const payment = await prisma.payment.findUnique({ where: { id: req.params.id } });
    if (!payment) return res.status(404).json({ error: 'Payment not found' });
    const result = await settleOrder(payment.razorpayOrderId, { source: 'admin' });
    await writeAudit({ actorUserId: req.userId!, targetUserId: payment.userId, action: 'PAYMENT_RECONCILED_BY_ADMIN', resourceType: 'payment', resourceId: payment.id, metadata: { result: result.status } });
    return res.json({ status: result.status, payment: paymentView(result.payment) });
  } catch (error) {
    if (error instanceof BillingError) return res.status(error.status).json({ error: error.message, code: error.code });
    return res.status(502).json({ error: 'Could not reach the payment provider' });
  }
};

export const reconcileAllPayments = async (req: AuthRequest, res: Response) => {
  const out = await reconcilePendingPayments(100);
  await writeAudit({ actorUserId: req.userId!, action: 'PAYMENTS_RECONCILE_SWEEP', resourceType: 'payment', metadata: out });
  return res.json(out);
};

export const getPlanAdmin = async (_req: AuthRequest, res: Response) => res.json({ plan: await getActivePlan() });

export const updatePlan = async (req: AuthRequest, res: Response) => {
  if (!needConfirm(req, res)) return;
  const { pricePaise, durationDays, isActive, name } = req.body ?? {};
  const data: Prisma.SubscriptionPlanUpdateInput = {};
  if (pricePaise !== undefined) {
    if (!Number.isInteger(pricePaise) || pricePaise < 100 || pricePaise > 10_000_000) return res.status(400).json({ error: 'pricePaise must be an integer between 100 and 10000000 (paise).' });
    data.pricePaise = pricePaise;
  }
  if (durationDays !== undefined) {
    if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) return res.status(400).json({ error: 'durationDays must be an integer between 1 and 3650.' });
    data.durationDays = durationDays;
  }
  if (isActive !== undefined) {
    if (typeof isActive !== 'boolean') return res.status(400).json({ error: 'isActive must be boolean' });
    data.isActive = isActive;
  }
  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.length > 80) return res.status(400).json({ error: 'Invalid plan name' });
    data.name = name.trim();
  }
  const before = await getActivePlan();
  const updated = await prisma.subscriptionPlan.update({ where: { id: before.id }, data });
  invalidateSettingsCache();
  await writeAudit({ actorUserId: req.userId!, action: 'PLAN_UPDATED', resourceType: 'subscription_plan', resourceId: updated.id, metadata: { before: { pricePaise: before.pricePaise, durationDays: before.durationDays, isActive: before.isActive }, changes: data as Record<string, unknown> } });
  return res.json({ plan: await getActivePlan(), note: 'Applies to new orders only; orders already created keep the price they were created with.' });
};

export const getSettingsAdmin = async (_req: AuthRequest, res: Response) => res.json({ trialDays: await getTrialDays() });

export const updateSettings = async (req: AuthRequest, res: Response) => {
  if (!needConfirm(req, res)) return;
  const days = req.body?.trialDays;
  if (!Number.isInteger(days) || days < 0 || days > 365) return res.status(400).json({ error: 'trialDays must be an integer between 0 and 365.' });
  const before = await getTrialDays();
  await setTrialDays(days, req.userId!);
  await writeAudit({ actorUserId: req.userId!, action: 'TRIAL_DAYS_UPDATED', resourceType: 'system_setting', resourceId: 'trial_days', metadata: { before, after: days } });
  return res.json({ trialDays: days, note: 'Applies to trials granted from now on; trials already started are never changed.' });
};

export const listFeaturesAdmin = async (_req: AuthRequest, res: Response) => {
  const features = await getFeatures();
  return res.json({ features: Array.from(features.values()) });
};

export const updateFeature = async (req: AuthRequest, res: Response) => {
  if (!needConfirm(req, res)) return;
  const key = req.params.key;
  const existing = (await getFeatures()).get(key);
  if (!existing) return res.status(404).json({ error: 'Unknown feature' });
  const body = req.body ?? {};
  const data: Prisma.FeatureConfigurationUpdateInput = {};
  for (const flag of ['trialEnabled', 'premiumEnabled', 'isEnabled'] as const) {
    if (body[flag] !== undefined) {
      if (typeof body[flag] !== 'boolean') return res.status(400).json({ error: `${flag} must be boolean` });
      data[flag] = body[flag];
    }
  }
  if (body.accessType !== undefined) {
    if (!['FREE', 'PREMIUM'].includes(body.accessType)) return res.status(400).json({ error: 'accessType must be FREE or PREMIUM' });
    data.accessType = body.accessType;
  }
  await prisma.featureConfiguration.upsert({
    where: { featureKey: key },
    update: data,
    create: {
      featureKey: key,
      displayName: existing.displayName,
      description: existing.description,
      accessType: (data.accessType as never) ?? existing.accessType,
      trialEnabled: (data.trialEnabled as boolean) ?? existing.trialEnabled,
      premiumEnabled: (data.premiumEnabled as boolean) ?? existing.premiumEnabled,
      isEnabled: (data.isEnabled as boolean) ?? existing.isEnabled
    }
  });
  invalidateFeatureCache();
  await writeAudit({ actorUserId: req.userId!, action: 'FEATURE_CONFIG_UPDATED', resourceType: 'feature_configuration', resourceId: key, metadata: { before: existing as unknown as Record<string, unknown>, changes: data as Record<string, unknown> } });
  return res.json({ feature: (await getFeatures()).get(key) });
};
