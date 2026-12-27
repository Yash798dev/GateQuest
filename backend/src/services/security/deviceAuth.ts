import { Prisma } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import prisma from '../../config/database';
import config from '../../config/env';
import { addDays, now } from '../clock';
import { getTrialDays } from '../access/settings';
import { sha256Hex, canonicalEmailHash } from '../../utils/email';
import { VerifiedDevice } from './deviceCrypto';
import { hashIp, maskIdentifier, recordSecurityEvent, SecurityEventType } from './events';

export const MESSAGES = {
  DEVICE_LIMIT:
    'Device limit reached. Your GateQuest account is already registered on two devices. Please use one of your registered devices or contact GateQuest support to request a device replacement.',
  ANOTHER_DEVICE_ACTIVE:
    'Another device is currently using your GateQuest account. Please log out from that device before continuing.',
  ACCOUNT_SWITCH:
    'This device is already linked to a different GateQuest account. Each device can belong to one account. Please sign in with the original account, or contact GateQuest support to transfer this device.',
  DEVICE_REVOKED:
    'This device has been removed from your GateQuest account. Contact GateQuest support if you believe this is a mistake.'
} as const;

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

interface EventDetail {
  type: SecurityEventType;
  existingDevices?: Array<Record<string, unknown>>;
}

/** A refusal that the caller turns into an HTTP response (and, optionally, a security event). */
export class DomainError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
    public event?: EventDetail,
    public publicExtra?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export function parseDurationMs(text: string): number {
  const m = /^(\d+)\s*([smhd])?$/.exec(text.trim());
  if (!m) return 7 * 24 * 3600 * 1000;
  const n = Number(m[1]);
  const unit = m[2] ?? 's';
  return n * { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit]!;
}

export const describeDevice = (d: { id: string; deviceName: string; deviceType: string; platform: string; browser: string; deviceIdentifierHash: string; registeredAt: Date; lastSeenAt: Date | null }) => ({
  id: d.id,
  name: d.deviceName,
  type: d.deviceType,
  platform: d.platform,
  browser: d.browser,
  identifier: maskIdentifier(d.deviceIdentifierHash),
  registeredAt: d.registeredAt.toISOString(),
  lastSeenAt: d.lastSeenAt?.toISOString() ?? null
});

type Tx = Prisma.TransactionClient;

export interface EstablishParams {
  userId: string;
  email: string;
  isAdmin: boolean;
  device: VerifiedDevice;
  meta: RequestMeta;
}

export interface Established {
  token: string;
  sessionId: string;
  deviceId: string;
  deviceIsNew: boolean;
  trial: 'GRANTED' | 'EXISTING' | 'DENIED' | 'DISABLED';
  trialIpAlert: boolean;
}

/**
 * Registers/recognises the device, enforces the two-device limit and the single-active-session rule,
 * creates the session and starts the trial — all in ONE transaction, serialised per account by a row lock.
 * Any refusal throws DomainError, which rolls everything back (no device row, no session, no trial).
 */
export async function establishSession(tx: Tx, p: EstablishParams): Promise<Established> {
  const at = now();

  // Serialise every login/registration/replacement of this account (races: two logins, two device registrations).
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${p.userId} FOR UPDATE`;

  // ---- 1. Device ------------------------------------------------------------------------------
  let deviceIsNew = false;
  let device = await tx.deviceRegistration.findUnique({
    where: { userId_deviceIdentifierHash: { userId: p.userId, deviceIdentifierHash: p.device.hash } }
  });

  if (device && device.status === 'REVOKED') {
    throw new DomainError('DEVICE_REVOKED', 403, MESSAGES.DEVICE_REVOKED, { type: 'REVOKED_DEVICE_LOGIN' });
  }

  if (!device) {
    const owner = await tx.deviceRegistration.findFirst({
      where: { deviceIdentifierHash: p.device.hash, status: 'ACTIVE', userId: { not: p.userId } },
      select: { id: true }
    });
    if (owner) throw new DomainError('DEVICE_BOUND_TO_OTHER_ACCOUNT', 403, MESSAGES.ACCOUNT_SWITCH, { type: 'ACCOUNT_SWITCH_ATTEMPT' });

    const active = await tx.deviceRegistration.findMany({ where: { userId: p.userId, status: 'ACTIVE' }, orderBy: { registeredAt: 'asc' } });
    if (active.length >= config.deviceLimit) {
      throw new DomainError('DEVICE_LIMIT_EXCEEDED', 403, MESSAGES.DEVICE_LIMIT, {
        type: 'DEVICE_LIMIT_EXCEEDED',
        existingDevices: active.map(describeDevice)
      });
    }
    try {
      device = await tx.deviceRegistration.create({
        data: {
          userId: p.userId,
          deviceIdentifierHash: p.device.hash,
          publicKeyJwk: p.device.jwk as unknown as Prisma.InputJsonValue,
          deviceName: p.device.name,
          deviceType: p.device.type,
          platform: p.device.platform,
          browser: p.device.browser,
          registeredAt: at,
          lastSeenAt: at
        }
      });
      deviceIsNew = true;
    } catch (error) {
      // Backstops for races that slipped past the row lock: DB trigger / partial unique index.
      if (String((error as Error).message).includes('DEVICE_LIMIT_EXCEEDED')) {
        throw new DomainError('DEVICE_LIMIT_EXCEEDED', 403, MESSAGES.DEVICE_LIMIT, { type: 'DEVICE_LIMIT_EXCEEDED' });
      }
      if ((error as { code?: string }).code === 'P2002') {
        throw new DomainError('DEVICE_BOUND_TO_OTHER_ACCOUNT', 403, MESSAGES.ACCOUNT_SWITCH, { type: 'ACCOUNT_SWITCH_ATTEMPT' });
      }
      throw error;
    }
  }

  // ---- 2. Single active session ---------------------------------------------------------------
  // An unused session stays signed in, but stops blocking the other registered device much sooner.
  const idleMs = Math.min(config.sessionTakeoverIdleMinutes, config.sessionIdleTimeoutMinutes) * 60 * 1000;
  const current = await tx.userSession.findFirst({ where: { userId: p.userId, status: 'ACTIVE' }, include: { device: true } });
  if (current) {
    const expired = current.expiresAt <= at;
    const stale = at.getTime() - current.lastActivityAt.getTime() > idleMs;
    if (expired || stale) {
      await tx.userSession.update({
        where: { id: current.id },
        data: { status: expired ? 'EXPIRED' : 'REVOKED', revokedAt: at, revokedReason: expired ? 'EXPIRED' : 'IDLE_TIMEOUT' }
      });
    } else if (current.deviceRegistrationId === device.id) {
      await tx.userSession.update({
        where: { id: current.id },
        data: { status: 'REVOKED', revokedAt: at, revokedReason: 'REPLACED_BY_NEW_LOGIN_ON_SAME_DEVICE' }
      });
    } else {
      throw new DomainError(
        'ANOTHER_DEVICE_ACTIVE',
        409,
        MESSAGES.ANOTHER_DEVICE_ACTIVE,
        { type: 'ANOTHER_DEVICE_ACTIVE', existingDevices: [describeDevice(current.device)] },
        { activeDevice: { name: current.device.deviceName, type: current.device.deviceType, platform: current.device.platform }, lastActivityAt: current.lastActivityAt.toISOString() }
      );
    }
  }

  // ---- 3. Session ------------------------------------------------------------------------------
  const sessionId = randomUUID();
  const token = jwt.sign({ userId: p.userId, sid: sessionId }, config.jwtSecret, { expiresIn: config.jwtExpiresIn } as jwt.SignOptions);
  try {
    await tx.userSession.create({
      data: {
        id: sessionId,
        userId: p.userId,
        deviceRegistrationId: device.id,
        sessionTokenHash: sha256Hex(token),
        status: 'ACTIVE',
        createdAt: at,
        lastActivityAt: at,
        expiresAt: new Date(at.getTime() + parseDurationMs(config.jwtExpiresIn))
      }
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      throw new DomainError('ANOTHER_DEVICE_ACTIVE', 409, MESSAGES.ANOTHER_DEVICE_ACTIVE, { type: 'ANOTHER_DEVICE_ACTIVE' });
    }
    throw error;
  }

  await tx.deviceRegistration.update({ where: { id: device.id }, data: { lastSeenAt: at } });
  await tx.user.update({ where: { id: p.userId }, data: { lastLoginAt: at } });

  // ---- 4. Trial (only after the device and session were accepted) ---------------------------------
  const trial = await grantTrialIfEligible(tx, p, at);

  return { token, sessionId, deviceId: device.id, deviceIsNew, trial: trial.outcome, trialIpAlert: trial.ipAlert };
}

async function grantTrialIfEligible(tx: Tx, p: EstablishParams, at: Date): Promise<{ outcome: Established['trial']; ipAlert: boolean }> {
  const existing = await tx.userSubscription.findUnique({ where: { userId: p.userId } });
  if (existing) return { outcome: 'EXISTING', ipAlert: false }; // trial history is immutable: never re-evaluated or reset

  const trialDays = await getTrialDays();
  if (trialDays <= 0) {
    await tx.userSubscription.create({ data: { userId: p.userId, trialStatus: 'NOT_STARTED' } });
    return { outcome: 'DISABLED', ipAlert: false };
  }

  const user = await tx.user.findUniqueOrThrow({ where: { id: p.userId }, select: { email: true, canonicalEmail: true } });
  const emailHash = canonicalEmailHash(user.canonicalEmail ?? user.email);
  const ipHash = hashIp(p.meta.ip);

  // Atomic, race-proof claim: unique(user), unique(canonical email), unique(device key).
  const claimed = await tx.$executeRaw`
    INSERT INTO trial_grants (id, user_id, canonical_email_hash, device_key_hash, ip_hash, granted_at)
    VALUES (${randomUUID()}, ${p.userId}, ${emailHash}, ${p.device.hash}, ${ipHash}, ${at})
    ON CONFLICT DO NOTHING`;

  if (claimed === 0) {
    const [byEmail, byDevice] = await Promise.all([
      tx.trialGrant.findUnique({ where: { canonicalEmailHash: emailHash }, select: { id: true } }),
      tx.trialGrant.findUnique({ where: { deviceKeyHash: p.device.hash }, select: { id: true } })
    ]);
    const reason = byDevice ? 'DEVICE_ALREADY_USED_TRIAL' : byEmail ? 'EMAIL_ALREADY_USED_TRIAL' : 'TRIAL_ALREADY_GRANTED';
    await tx.userSubscription.create({ data: { userId: p.userId, trialStatus: 'NOT_STARTED', trialDeniedReason: reason } });
    return { outcome: 'DENIED', ipAlert: false };
  }

  await tx.userSubscription.create({
    data: {
      userId: p.userId,
      trialStatus: 'ACTIVE',
      trialGrantedAt: at,
      trialStartedAt: at,
      trialEndsAt: addDays(at, trialDays) // exactly N x 24h from the recorded server timestamp
    }
  });

  let ipAlert = false;
  if (ipHash) {
    const recent = await tx.trialGrant.count({ where: { ipHash, grantedAt: { gte: addDays(at, -30) } } });
    ipAlert = recent >= config.trialIpAlertThreshold;
  }
  return { outcome: 'GRANTED', ipAlert };
}

/** Runs the pipeline in a transaction; on refusal records the security event (after rollback) and rethrows. */
export async function runEstablish(
  params: EstablishParams,
  work?: (tx: Tx) => Promise<void>,
  context: { accountEmail?: string } = {}
): Promise<Established> {
  try {
    const result = await prisma.$transaction(
      async tx => {
        if (work) await work(tx);
        return establishSession(tx, params);
      },
      { timeout: 20_000, maxWait: 10_000 }
    );
    if (result.trialIpAlert) {
      void recordSecurityEvent({
        type: 'REPEATED_TRIAL_SIGNUP',
        userId: params.userId,
        accountEmail: params.email,
        ip: params.meta.ip,
        userAgent: params.meta.userAgent,
        dedupeKey: `REPEATED_TRIAL_SIGNUP:${hashIp(params.meta.ip)}`,
        metadata: { thresholdPer30Days: config.trialIpAlertThreshold }
      });
    }
    if (result.trial === 'DENIED') {
      void recordSecurityEvent({ type: 'TRIAL_DENIED', userId: params.userId, accountEmail: params.email, ip: params.meta.ip, userAgent: params.meta.userAgent, attemptedDevice: deviceInfo(params.device) });
    }
    return result;
  } catch (error) {
    if (error instanceof DomainError && error.event) {
      await recordSecurityEvent({
        type: error.event.type,
        userId: params.userId,
        accountEmail: context.accountEmail ?? params.email,
        attemptedDevice: deviceInfo(params.device),
        existingDevices: error.event.existingDevices ?? null,
        ip: params.meta.ip,
        userAgent: params.meta.userAgent,
        dedupeKey: `${error.event.type}:${params.userId}:${params.device.hash}`
      });
    }
    throw error;
  }
}

export const deviceInfo = (d: VerifiedDevice) => ({
  identifier: maskIdentifier(d.hash),
  name: d.name,
  type: d.type,
  platform: d.platform,
  browser: d.browser
});

export async function revokeSession(sessionId: string, reason: string): Promise<boolean> {
  const res = await prisma.userSession.updateMany({
    where: { id: sessionId, status: 'ACTIVE' },
    data: { status: 'REVOKED', revokedAt: now(), revokedReason: reason }
  });
  return res.count > 0;
}

export async function revokeAllSessionsForUser(userId: string, reason: string, tx: Tx | typeof prisma = prisma): Promise<number> {
  const res = await tx.userSession.updateMany({
    where: { userId, status: 'ACTIVE' },
    data: { status: 'REVOKED', revokedAt: now(), revokedReason: reason }
  });
  return res.count;
}

export async function listDevices(userId: string) {
  const [devices, activeSession] = await Promise.all([
    prisma.deviceRegistration.findMany({ where: { userId, status: 'ACTIVE' }, orderBy: { registeredAt: 'asc' } }),
    prisma.userSession.findFirst({ where: { userId, status: 'ACTIVE' } })
  ]);
  const idleMs = config.sessionIdleTimeoutMinutes * 60 * 1000;
  const live = activeSession && activeSession.expiresAt > now() && now().getTime() - activeSession.lastActivityAt.getTime() <= idleMs ? activeSession : null;
  return {
    limit: config.deviceLimit,
    used: devices.length,
    devices: devices.map(d => ({
      ...describeDevice(d),
      hasActiveSession: live?.deviceRegistrationId === d.id,
      lastActivityAt: live?.deviceRegistrationId === d.id ? live.lastActivityAt.toISOString() : null
    }))
  };
}

