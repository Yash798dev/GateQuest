import { Prisma } from '@prisma/client';
import prisma from '../../config/database';
import config from '../../config/env';
import { addMinutes, now } from '../clock';
import { sha256Hex } from '../../utils/email';

export type SecurityEventType =
  | 'DEVICE_LIMIT_EXCEEDED'
  | 'ACCOUNT_SWITCH_ATTEMPT'
  | 'ANOTHER_DEVICE_ACTIVE'
  | 'REVOKED_DEVICE_LOGIN'
  | 'INVALID_DEVICE_PROOF'
  | 'TRIAL_DENIED'
  | 'REPEATED_TRIAL_SIGNUP'
  | 'DEVICE_REPLACEMENT_REQUESTED'
  | 'DEVICE_REPLACEMENT_APPROVED'
  | 'DEVICE_REPLACEMENT_REJECTED'
  | 'PAYMENT_SIGNATURE_INVALID'
  | 'PAYMENT_MISMATCH'
  | 'WEBHOOK_SIGNATURE_INVALID';

/** Events that page administrators. Everything is still stored, only these create notifications. */
const NOTIFY_TYPES = new Set<SecurityEventType>([
  'DEVICE_LIMIT_EXCEEDED',
  'ACCOUNT_SWITCH_ATTEMPT',
  'DEVICE_REPLACEMENT_REQUESTED',
  'PAYMENT_MISMATCH',
  'WEBHOOK_SIGNATURE_INVALID',
  'REPEATED_TRIAL_SIGNUP'
]);

const DEDUPE_WINDOW_MINUTES = 60;
const MAX_ADMIN_NOTIFICATIONS_PER_HOUR = 30;

/** Privacy safeguard: keep enough for abuse review, not enough to pinpoint a household. */
export function maskIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v4)) return v4.split('.').slice(0, 3).join('.') + '.0';
  if (ip.includes(':')) return ip.split(':').slice(0, 3).join(':') + '::';
  return null;
}

export const hashIp = (ip: string | undefined | null): string | null =>
  ip ? sha256Hex(`ip|${config.jwtSecret}|${ip.replace(/^::ffff:/, '')}`) : null;

export const maskIdentifier = (hash: string | null | undefined): string | null =>
  hash ? `${hash.slice(0, 6)}…${hash.slice(-4)}` : null;

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!domain) return null;
  return `${local.slice(0, 2)}${'*'.repeat(Math.max(1, local.length - 2))}@${domain}`;
}

export interface RecordEventInput {
  type: SecurityEventType;
  severity?: 'low' | 'medium' | 'high';
  userId?: string | null;
  accountEmail?: string | null;
  attemptedDevice?: Record<string, unknown> | null;
  existingDevices?: Array<Record<string, unknown>> | null;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
  dedupeKey?: string;
}

/**
 * Persists a security event FIRST and independently of any notification channel. It never throws:
 * callers (login, payments) must keep their own decision (e.g. a blocked login stays blocked) even if
 * the database, e-mail or webhook is unavailable.
 */
export async function recordSecurityEvent(input: RecordEventInput): Promise<string | null> {
  try {
    const at = now();
    const dedupeKey = input.dedupeKey ?? `${input.type}:${input.userId ?? 'anon'}`;

    const recent = await prisma.securityEvent.findFirst({
      where: { dedupeKey, lastOccurredAt: { gte: addMinutes(at, -DEDUPE_WINDOW_MINUTES) } },
      orderBy: { lastOccurredAt: 'desc' }
    });
    if (recent) {
      await prisma.securityEvent.update({
        where: { id: recent.id },
        data: { occurrenceCount: { increment: 1 }, lastOccurredAt: at }
      });
      return recent.id;
    }

    const event = await prisma.securityEvent.create({
      data: {
        userId: input.userId ?? null,
        eventType: input.type,
        severity: input.severity ?? (NOTIFY_TYPES.has(input.type) ? 'high' : 'low'),
        accountEmail: input.accountEmail ?? null,
        attemptedDevice: (input.attemptedDevice ?? undefined) as Prisma.InputJsonValue | undefined,
        existingDevices: (input.existingDevices ?? undefined) as Prisma.InputJsonValue | undefined,
        eventMetadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        ipAddress: maskIp(input.ip),
        userAgent: input.userAgent ? input.userAgent.slice(0, 300) : null,
        dedupeKey,
        notificationStatus: NOTIFY_TYPES.has(input.type) ? 'PENDING' : 'SKIPPED',
        createdAt: at,
        lastOccurredAt: at
      }
    });

    if (NOTIFY_TYPES.has(input.type)) {
      void deliverAdminNotification(event.id, input).catch(() => undefined);
    }
    return event.id;
  } catch (error) {
    console.error('Failed to record security event:', (error as Error).message);
    return null;
  }
}

const TITLES: Record<string, string> = {
  DEVICE_LIMIT_EXCEEDED: 'Third-device login blocked',
  ACCOUNT_SWITCH_ATTEMPT: 'Device already linked to another account',
  DEVICE_REPLACEMENT_REQUESTED: 'Device replacement request awaiting review',
  PAYMENT_MISMATCH: 'Payment verification mismatch',
  WEBHOOK_SIGNATURE_INVALID: 'Webhook with invalid signature rejected',
  REPEATED_TRIAL_SIGNUP: 'Many trial sign-ups from one network'
};

async function deliverAdminNotification(eventId: string, input: RecordEventInput): Promise<void> {
  let status = 'SENT';
  try {
    const since = addMinutes(now(), -60);
    const recentCount = await prisma.notification.count({ where: { audience: 'ADMIN', createdAt: { gte: since } } });
    if (recentCount >= MAX_ADMIN_NOTIFICATIONS_PER_HOUR) {
      status = 'RATE_LIMITED';
    } else {
      await prisma.notification.create({
        data: {
          audience: 'ADMIN',
          type: input.type,
          title: TITLES[input.type] ?? input.type,
          body: input.accountEmail ? `Account ${maskEmail(input.accountEmail)}` : 'See the Security Alerts tab for details.',
          data: { eventId }
        }
      });
      if (config.adminAlertWebhookUrl) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const res = await fetch(config.adminAlertWebhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: `[GateQuest] ${TITLES[input.type] ?? input.type} (event ${eventId})` }),
            signal: controller.signal
          }).finally(() => clearTimeout(timer));
          if (!res.ok) status = 'PARTIAL';
        } catch {
          status = 'PARTIAL';
        }
      }
    }
  } catch {
    status = 'FAILED';
  }
  await prisma.securityEvent.update({ where: { id: eventId }, data: { notificationStatus: status } }).catch(() => undefined);
}

export async function notifyUser(userId: string, type: string, title: string, body: string, data?: Record<string, unknown>): Promise<void> {
  try {
    await prisma.notification.create({
      data: { audience: 'USER', userId, type, title, body, data: (data ?? undefined) as Prisma.InputJsonValue | undefined }
    });
  } catch (error) {
    console.error('Failed to create user notification:', (error as Error).message);
  }
}

export interface AuditInput {
  actorUserId?: string | null;
  targetUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown> | null;
}

type Db = Prisma.TransactionClient | typeof prisma;

/** Pass a transaction client to make the audit row atomic with the change it describes. */
export async function writeAudit(input: AuditInput, db: Db = prisma): Promise<void> {
  await db.auditLog.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      targetUserId: input.targetUserId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      createdAt: now()
    }
  });
}
