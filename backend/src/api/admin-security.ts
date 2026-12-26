import { Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { addDays, now } from '../services/clock';
import { DomainError, describeDevice } from '../services/security/deviceAuth';
import { approveReplacement, rejectReplacement, VERIFICATION_METHODS } from '../services/security/replacement';
import { maskEmail, writeAudit } from '../services/security/events';

const BLOCKING_TYPES = ['DEVICE_LIMIT_EXCEEDED', 'ACCOUNT_SWITCH_ATTEMPT', 'ANOTHER_DEVICE_ACTIVE', 'REVOKED_DEVICE_LOGIN'];

function paging(req: AuthRequest) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
  const page = Math.max(Number(req.query.page) || 1, 1);
  return { take: limit, skip: (page - 1) * limit, page, limit };
}

function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof DomainError) return res.status(error.status).json({ error: error.message, code: error.code });
  console.error(fallback, (error as Error).message);
  return res.status(500).json({ error: fallback });
}

const eventView = (e: any) => ({
  id: e.id,
  type: e.eventType,
  severity: e.severity,
  userId: e.userId,
  accountEmail: e.accountEmail,
  attemptedDevice: e.attemptedDevice,
  existingDevices: e.existingDevices,
  metadata: e.eventMetadata,
  ipAddress: e.ipAddress,
  userAgent: e.userAgent,
  occurrenceCount: e.occurrenceCount,
  reviewStatus: e.reviewStatus,
  reviewedAt: e.reviewedAt,
  reviewNote: e.reviewNote,
  notificationStatus: e.notificationStatus,
  createdAt: e.createdAt,
  lastOccurredAt: e.lastOccurredAt
});

export const getSecuritySummary = async (_req: AuthRequest, res: Response) => {
  try {
    const since = addDays(now(), -30);
    const [total, open, byType, pendingReplacements, recentBlocked, unread] = await Promise.all([
      prisma.securityEvent.count(),
      prisma.securityEvent.count({ where: { reviewStatus: 'OPEN' } }),
      prisma.securityEvent.groupBy({ by: ['eventType'], where: { createdAt: { gte: since } }, _count: { _all: true }, _sum: { occurrenceCount: true } }),
      prisma.deviceReplacementRequest.count({ where: { status: 'PENDING' } }),
      prisma.securityEvent.findMany({ where: { eventType: { in: BLOCKING_TYPES } }, orderBy: { lastOccurredAt: 'desc' }, take: 10 }),
      prisma.notification.count({ where: { audience: 'ADMIN', readAt: null } })
    ]);
    const sum = (t: string) => byType.find(b => b.eventType === t)?._sum.occurrenceCount ?? 0;
    return res.json({
      totalEvents: total,
      openEvents: open,
      last30Days: Object.fromEntries(byType.map(b => [b.eventType, { events: b._count._all, attempts: b._sum.occurrenceCount ?? 0 }])),
      thirdDeviceAttempts: sum('DEVICE_LIMIT_EXCEEDED'),
      repeatedSuspiciousRegistrations: sum('REPEATED_TRIAL_SIGNUP') + sum('TRIAL_DENIED'),
      accountSwitchingAttempts: sum('ACCOUNT_SWITCH_ATTEMPT'),
      deviceReplacementRequests: sum('DEVICE_REPLACEMENT_REQUESTED'),
      pendingReplacements,
      unreadNotifications: unread,
      recentBlockedLogins: recentBlocked.map(eventView)
    });
  } catch (error) {
    return fail(res, error, 'Failed to load security summary');
  }
};

export const listSecurityEvents = async (req: AuthRequest, res: Response) => {
  try {
    const { take, skip, page, limit } = paging(req);
    const where: Prisma.SecurityEventWhereInput = {};
    if (typeof req.query.type === 'string' && req.query.type) where.eventType = req.query.type;
    if (typeof req.query.status === 'string' && ['OPEN', 'REVIEWED', 'DISMISSED', 'ACTIONED'].includes(req.query.status)) where.reviewStatus = req.query.status as never;
    if (typeof req.query.search === 'string' && req.query.search.trim()) where.accountEmail = { contains: req.query.search.trim(), mode: 'insensitive' };
    const [items, total] = await Promise.all([
      prisma.securityEvent.findMany({ where, orderBy: { lastOccurredAt: 'desc' }, take, skip }),
      prisma.securityEvent.count({ where })
    ]);
    return res.json({ events: items.map(eventView), total, page, limit });
  } catch (error) {
    return fail(res, error, 'Failed to load security events');
  }
};

export const getSecurityEvent = async (req: AuthRequest, res: Response) => {
  try {
    const event = await prisma.securityEvent.findUnique({ where: { id: req.params.id } });
    if (!event) return res.status(404).json({ error: 'Event not found' });
    const devices = event.userId
      ? await prisma.deviceRegistration.findMany({ where: { userId: event.userId }, orderBy: { registeredAt: 'asc' } })
      : [];
    const requests = event.userId
      ? await prisma.deviceReplacementRequest.findMany({ where: { userId: event.userId }, orderBy: { requestedAt: 'desc' }, take: 5 })
      : [];
    return res.json({
      event: eventView(event),
      registeredDevices: devices.map(d => ({ ...describeDevice(d), status: d.status, revokedAt: d.revokedAt })),
      replacementRequests: requests.map(r => ({ id: r.id, status: r.status, requestedAt: r.requestedAt }))
    });
  } catch (error) {
    return fail(res, error, 'Failed to load event');
  }
};

export const reviewSecurityEvent = async (req: AuthRequest, res: Response) => {
  try {
    const status = String(req.body?.reviewStatus ?? '');
    if (!['REVIEWED', 'DISMISSED', 'ACTIONED', 'OPEN'].includes(status)) return res.status(400).json({ error: 'Invalid review status' });
    const note = typeof req.body?.reviewNote === 'string' ? req.body.reviewNote.trim().slice(0, 500) : null;
    const updated = await prisma.$transaction(async tx => {
      const ev = await tx.securityEvent.findUnique({ where: { id: req.params.id } });
      if (!ev) return null;
      const u = await tx.securityEvent.update({
        where: { id: ev.id },
        data: { reviewStatus: status as never, reviewNote: note, reviewedById: req.userId!, reviewedAt: now() }
      });
      await writeAudit({ actorUserId: req.userId!, targetUserId: ev.userId, action: 'SECURITY_EVENT_REVIEWED', resourceType: 'security_event', resourceId: ev.id, metadata: { status, note } }, tx);
      return u;
    });
    if (!updated) return res.status(404).json({ error: 'Event not found' });
    return res.json({ event: eventView(updated) });
  } catch (error) {
    return fail(res, error, 'Failed to update event');
  }
};

export const listAdminNotifications = async (_req: AuthRequest, res: Response) => {
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { audience: 'ADMIN' }, orderBy: { createdAt: 'desc' }, take: 30 }),
    prisma.notification.count({ where: { audience: 'ADMIN', readAt: null } })
  ]);
  return res.json({ unread, notifications: items });
};

export const markAdminNotificationsRead = async (_req: AuthRequest, res: Response) => {
  await prisma.notification.updateMany({ where: { audience: 'ADMIN', readAt: null }, data: { readAt: now() } });
  return res.json({ success: true });
};

export const listReplacementRequests = async (req: AuthRequest, res: Response) => {
  try {
    const { take, skip, page, limit } = paging(req);
    const where: Prisma.DeviceReplacementRequestWhereInput = {};
    if (typeof req.query.status === 'string' && ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(req.query.status)) where.status = req.query.status as never;
    const [rows, total] = await Promise.all([
      prisma.deviceReplacementRequest.findMany({ where, orderBy: { requestedAt: 'desc' }, take, skip, include: { user: { select: { email: true, fullName: true } } } }),
      prisma.deviceReplacementRequest.count({ where })
    ]);
    const oldDevices = await prisma.deviceRegistration.findMany({ where: { id: { in: rows.map(r => r.oldDeviceId) } } });
    const byId = new Map(oldDevices.map(d => [d.id, d]));
    return res.json({
      verificationMethods: VERIFICATION_METHODS,
      requests: rows.map(r => ({
        id: r.id,
        status: r.status,
        userId: r.userId,
        accountEmail: r.user.email,
        accountName: r.user.fullName,
        reason: r.reason,
        contactNote: r.contactNote,
        requestedAt: r.requestedAt,
        requestedIp: r.requestedIp,
        oldDevice: byId.get(r.oldDeviceId) ? { ...describeDevice(byId.get(r.oldDeviceId)!), status: byId.get(r.oldDeviceId)!.status } : null,
        newDevice: { name: r.newDeviceName, type: r.newDeviceType, platform: r.newPlatform, browser: r.newBrowser },
        reviewedAt: r.reviewedAt,
        verificationMethod: r.verificationMethod,
        verificationNote: r.verificationNote,
        decisionNote: r.decisionNote
      })),
      total,
      page,
      limit
    });
  } catch (error) {
    return fail(res, error, 'Failed to load replacement requests');
  }
};

export const approveReplacementRequest = async (req: AuthRequest, res: Response) => {
  try {
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'Confirmation is required to replace a device.', code: 'CONFIRMATION_REQUIRED' });
    const result = await approveReplacement(req.userId!, req.params.id, req.body ?? {});
    return res.json({ success: true, ...result });
  } catch (error) {
    return fail(res, error, 'Failed to approve replacement');
  }
};

export const rejectReplacementRequest = async (req: AuthRequest, res: Response) => {
  try {
    await rejectReplacement(req.userId!, req.params.id, req.body ?? {});
    return res.json({ success: true });
  } catch (error) {
    return fail(res, error, 'Failed to reject replacement');
  }
};

export const getUserDevicesAdmin = async (req: AuthRequest, res: Response) => {
  const devices = await prisma.deviceRegistration.findMany({ where: { userId: req.params.userId }, orderBy: { registeredAt: 'asc' } });
  return res.json({ devices: devices.map(d => ({ ...describeDevice(d), status: d.status, revokedAt: d.revokedAt, revokedReason: d.revokedReason })) });
};

export const listAuditLogs = async (req: AuthRequest, res: Response) => {
  const { take, skip, page, limit } = paging(req);
  const where: Prisma.AuditLogWhereInput = {};
  if (typeof req.query.action === 'string' && req.query.action) where.action = req.query.action;
  if (typeof req.query.userId === 'string' && req.query.userId) where.OR = [{ targetUserId: req.query.userId }, { actorUserId: req.query.userId }];
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip }),
    prisma.auditLog.count({ where })
  ]);
  const ids = Array.from(new Set(rows.flatMap(r => [r.actorUserId, r.targetUserId]).filter(Boolean) as string[]));
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } });
  const emails = new Map(users.map(u => [u.id, u.email]));
  return res.json({
    logs: rows.map(r => ({ ...r, actorEmail: r.actorUserId ? maskEmail(emails.get(r.actorUserId)) : null, targetEmail: r.targetUserId ? emails.get(r.targetUserId) ?? null : null })),
    total,
    page,
    limit
  });
};
