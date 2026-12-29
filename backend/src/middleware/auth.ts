import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import config from '../config/env';
import prisma from '../config/database';
import { now } from '../services/clock';
import { sha256Hex } from '../utils/email';
import { touchActivity } from '../services/engagement/activity';
import { AccessDecision, EntitlementSnapshot, Principal } from '../services/access/entitlement';
import { verifyRequestProof } from '../services/security/deviceCrypto';
import { DepartmentCode, toDepartment } from '../services/department';

export interface AuthRequest extends Request {
  userId?: string;
  user?: {
    id: string;
    email: string;
    isAdmin: boolean;
    department: DepartmentCode;
  };
  /** Session + device loaded and validated from the database for this request. */
  auth?: {
    principal: { user: NonNullable<Principal['user']>; session: NonNullable<Principal['session']>; device: NonNullable<Principal['device']> };
    sessionId: string;
    deviceId: string;
    token: string;
  };
  accessMemo?: Map<string, AccessDecision>;
  entitlementMemo?: EntitlementSnapshot;
}

export class AuthFailure extends Error {
  constructor(public code: string, message: string, public status = 401) {
    super(message);
  }
}

const TOUCH_INTERVAL_MS = 60_000;

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.substring(7);
}

/**
 * Validates the JWT AND the server-side session + device on every request. A signed token alone is
 * never enough: a revoked session, revoked device or deactivated account is rejected immediately.
 */
export async function resolveAuth(req: AuthRequest): Promise<NonNullable<AuthRequest['auth']> & { email: string; isAdmin: boolean; department: DepartmentCode }> {
  const token = bearerToken(req);
  if (!token) throw new AuthFailure('AUTH_REQUIRED', 'Authentication required');

  let decoded: { userId?: string; sid?: string };
  try {
    decoded = jwt.verify(token, config.jwtSecret) as { userId?: string; sid?: string };
  } catch {
    throw new AuthFailure('AUTH_REQUIRED', 'Authentication required');
  }
  if (!decoded.userId) throw new AuthFailure('AUTH_REQUIRED', 'Authentication required');
  if (!decoded.sid) throw new AuthFailure('SESSION_UPGRADE_REQUIRED', 'Please sign in again to continue.');

  const session = await prisma.userSession.findUnique({
    where: { id: decoded.sid },
    include: { device: true, user: { select: { id: true, email: true, isAdmin: true, isActive: true, targetDepartment: true } } }
  });
  const at = now();
  if (!session || session.userId !== decoded.userId || session.sessionTokenHash !== sha256Hex(token)) {
    throw new AuthFailure('SESSION_INVALID', 'Your session is no longer valid. Please sign in again.');
  }
  if (session.status === 'REVOKED') {
    throw new AuthFailure('SESSION_REVOKED', 'You were signed out of this device. Please sign in again.');
  }
  if (session.status === 'EXPIRED' || session.expiresAt <= at) {
    throw new AuthFailure('SESSION_EXPIRED', 'Your session has expired. Please sign in again.');
  }
  if (at.getTime() - session.lastActivityAt.getTime() > config.sessionIdleTimeoutMinutes * 60 * 1000) {
    await prisma.userSession
      .updateMany({ where: { id: session.id, status: 'ACTIVE' }, data: { status: 'EXPIRED', revokedAt: at, revokedReason: 'IDLE_TIMEOUT' } })
      .catch(() => undefined);
    throw new AuthFailure('SESSION_EXPIRED', 'You were signed out after a period of inactivity. Please sign in again.');
  }
  if (session.device.status !== 'ACTIVE') {
    throw new AuthFailure('DEVICE_REVOKED', 'This device is no longer registered for your account.');
  }
  if (!session.user.isActive) {
    throw new AuthFailure('ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (config.requireRequestProof && !verifyRequestProof(req.get('x-device-proof'), session.device.publicKeyJwk, session.id, req.method)) {
    throw new AuthFailure('DEVICE_PROOF_INVALID', 'This request did not come from your registered device. Please sign in again.');
  }

  if (at.getTime() - session.lastActivityAt.getTime() > TOUCH_INTERVAL_MS) {
    prisma.userSession.updateMany({ where: { id: session.id, status: 'ACTIVE' }, data: { lastActivityAt: at } }).catch(() => undefined);
    prisma.deviceRegistration.updateMany({ where: { id: session.device.id }, data: { lastSeenAt: at } }).catch(() => undefined);
  }

  return {
    principal: {
      user: { id: session.user.id, isActive: session.user.isActive, isAdmin: session.user.isAdmin },
      session: { id: session.id, userId: session.userId, deviceRegistrationId: session.deviceRegistrationId, status: session.status, expiresAt: session.expiresAt },
      device: { id: session.device.id, userId: session.device.userId, status: session.device.status }
    },
    sessionId: session.id,
    deviceId: session.device.id,
    token,
    email: session.user.email,
    isAdmin: session.user.isAdmin,
    department: toDepartment(session.user.targetDepartment)
  };
}

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const resolved = await resolveAuth(req);
    req.userId = resolved.principal.user.id;
    req.user = { id: resolved.principal.user.id, email: resolved.email, isAdmin: resolved.isAdmin, department: resolved.department };
    req.auth = { principal: resolved.principal, sessionId: resolved.sessionId, deviceId: resolved.deviceId, token: resolved.token };
    await touchActivity(resolved.principal.user.id);
    return next();
  } catch (error) {
    if (error instanceof AuthFailure) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    return next(error);
  }
};

export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    const resolved = await resolveAuth(req);
    req.userId = resolved.principal.user.id;
    req.user = { id: resolved.principal.user.id, email: resolved.email, isAdmin: resolved.isAdmin, department: resolved.department };
    req.auth = { principal: resolved.principal, sessionId: resolved.sessionId, deviceId: resolved.deviceId, token: resolved.token };
    await touchActivity(resolved.principal.user.id);
  } catch {
    // Anonymous callers (and invalid tokens) simply continue unauthenticated on public routes.
  }
  return next();
};

export const requireAdmin = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.userId) {
    return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
  }
  try {
    // Re-read from the database: admin rights are never taken from the token or the client.
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { isAdmin: true, isActive: true }
    });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Account is not active', code: 'ACCOUNT_INACTIVE' });
    }
    if (!user.isAdmin) {
      return res.status(403).json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};
