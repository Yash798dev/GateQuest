import { Request, Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { loadEntitlement } from '../services/access/entitlement';
import { DomainError, listDevices } from '../services/security/deviceAuth';
import { listDevicesForReplacement, requestDeviceReplacement } from '../services/security/replacement';
import { recordSecurityEvent } from '../services/security/events';

export const getMyDevices = async (req: AuthRequest, res: Response) => {
  const [devices, requests] = await Promise.all([
    listDevices(req.userId!),
    prisma.deviceReplacementRequest.findMany({
      where: { userId: req.userId! },
      orderBy: { requestedAt: 'desc' },
      take: 5,
      select: { id: true, status: true, requestedAt: true, reviewedAt: true, newDeviceName: true, decisionNote: true }
    })
  ]);
  return res.json({ ...devices, currentDeviceId: req.auth!.deviceId, replacementRequests: requests });
};

/** Keeps the session warm while a tab is open, so an open-but-idle device is not mistaken for abandoned. */
export const heartbeat = async (req: AuthRequest, res: Response) => {
  const entitlement = await loadEntitlement(req.userId!, req.user!.isAdmin);
  return res.json({ ok: true, serverTime: new Date().toISOString(), tier: entitlement.tier });
};

export const getMyNotifications = async (req: AuthRequest, res: Response) => {
  const category = typeof req.query.category === 'string' ? req.query.category : undefined;
  const page = Math.max(0, Number.parseInt(String(req.query.page ?? '0'), 10) || 0);
  const mine = { audience: 'USER' as const, userId: req.userId!, dismissedAt: null };
  const [items, unread, total] = await Promise.all([
    prisma.notification.findMany({ where: { ...mine, ...(category && { category }) }, orderBy: { createdAt: 'desc' }, take: 30, skip: page * 30 }),
    prisma.notification.count({ where: { ...mine, readAt: null } }),
    prisma.notification.count({ where: { ...mine, ...(category && { category }) } })
  ]);
  return res.json({
    unread,
    total,
    notifications: items.map(n => ({ id: n.id, type: n.type, category: n.category, link: n.link, title: n.title, body: n.body, readAt: n.readAt, createdAt: n.createdAt }))
  });
};

export const markMyNotificationsRead = async (req: AuthRequest, res: Response) => {
  await prisma.notification.updateMany({ where: { audience: 'USER', userId: req.userId!, readAt: null }, data: { readAt: new Date() } });
  return res.json({ success: true });
};

function sendError(res: Response, error: unknown, fallback: string) {
  if (error instanceof DomainError) {
    return res.status(error.status).json({ error: error.message, code: error.code });
  }
  console.error(fallback, (error as Error).message);
  return res.status(500).json({ error: fallback });
}

/** Public (password-authenticated): which devices can be replaced? */
export const replacementDevices = async (req: Request, res: Response) => {
  try {
    return res.json({ devices: await listDevicesForReplacement(req.body?.email, req.body?.password) });
  } catch (error) {
    return sendError(res, error, 'Failed to load devices');
  }
};

/** Public (password + proof of the NEW device's key). Creates a request only; an admin must approve it. */
export const submitReplacement = async (req: Request, res: Response) => {
  try {
    const created = await requestDeviceReplacement({
      email: req.body?.email,
      password: req.body?.password,
      device: req.body?.device,
      oldDeviceId: req.body?.oldDeviceId,
      reason: req.body?.reason,
      contactNote: req.body?.contactNote,
      meta: { ip: req.ip, userAgent: req.get('user-agent') || undefined }
    });
    return res.status(201).json({
      ...created,
      message: 'Request received. An administrator will verify your identity and replace the device. You will be able to sign in on the new device once it is approved.'
    });
  } catch (error) {
    if (error instanceof DomainError && error.event) {
      await recordSecurityEvent({ type: error.event.type, accountEmail: String(req.body?.email ?? ''), ip: req.ip, userAgent: req.get('user-agent') });
    }
    return sendError(res, error, 'Failed to submit replacement request');
  }
};
