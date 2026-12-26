import bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import prisma from '../../config/database';
import config from '../../config/env';
import { addDays, now } from '../clock';
import { DeviceProofError, VerifiedDevice, verifyDeviceProof } from './deviceCrypto';
import { DomainError, describeDevice, deviceInfo } from './deviceAuth';
import { notifyUser, recordSecurityEvent, writeAudit } from './events';

export const VERIFICATION_METHODS = ['PAYMENT_RECEIPT', 'REGISTERED_PHONE_CALL', 'SUPPORT_TICKET_EVIDENCE', 'GOVERNMENT_ID', 'OTHER'] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

async function authenticateAccount(email: unknown, password: unknown) {
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    throw new DomainError('INVALID_REQUEST', 400, 'Email and password are required');
  }
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  // Same generic answer for unknown user / bad password / inactive account.
  if (!user || !user.isActive || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new DomainError('INVALID_CREDENTIALS', 401, 'Invalid email or password');
  }
  return user;
}

/** Password-authenticated list of the account's registered devices (used by the public replacement form). */
export async function listDevicesForReplacement(email: unknown, password: unknown) {
  const user = await authenticateAccount(email, password);
  const devices = await prisma.deviceRegistration.findMany({ where: { userId: user.id, status: 'ACTIVE' }, orderBy: { registeredAt: 'asc' } });
  return devices.map(describeDevice);
}

export interface ReplacementInput {
  email: unknown;
  password: unknown;
  device: unknown;
  oldDeviceId: unknown;
  reason: unknown;
  contactNote?: unknown;
  meta: { ip?: string; userAgent?: string };
}

export async function requestDeviceReplacement(input: ReplacementInput) {
  const user = await authenticateAccount(input.email, input.password);

  let device: VerifiedDevice;
  try {
    device = verifyDeviceProof(input.device as never, 'replace', user.email);
  } catch (error) {
    if (error instanceof DeviceProofError) throw new DomainError('INVALID_DEVICE_PROOF', 400, error.message);
    throw error;
  }

  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  if (reason.length < 10) throw new DomainError('INVALID_REQUEST', 400, 'Please describe why you need a replacement (at least 10 characters).');
  const contactNote = typeof input.contactNote === 'string' ? input.contactNote.trim().slice(0, 300) : null;

  const since = addDays(now(), -1);
  const recent = await prisma.deviceReplacementRequest.count({ where: { userId: user.id, requestedAt: { gte: since } } });
  if (recent >= config.deviceReplacementMaxPerDay) {
    throw new DomainError('RATE_LIMITED', 429, 'Too many replacement requests. Please wait 24 hours or contact support.');
  }

  const created = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
    const old = await tx.deviceRegistration.findFirst({ where: { id: String(input.oldDeviceId ?? ''), userId: user.id, status: 'ACTIVE' } });
    if (!old) throw new DomainError('OLD_DEVICE_NOT_FOUND', 404, 'The device to replace was not found on your account.');

    const same = await tx.deviceRegistration.findUnique({ where: { userId_deviceIdentifierHash: { userId: user.id, deviceIdentifierHash: device.hash } } });
    if (same?.status === 'ACTIVE') throw new DomainError('DEVICE_ALREADY_REGISTERED', 409, 'This device is already registered on your account. You can sign in normally.');
    if (same?.status === 'REVOKED') throw new DomainError('DEVICE_REVOKED', 403, 'This device was previously removed from your account. Please contact support.');
    const other = await tx.deviceRegistration.findFirst({ where: { deviceIdentifierHash: device.hash, status: 'ACTIVE', userId: { not: user.id } } });
    if (other) throw new DomainError('DEVICE_BOUND_TO_OTHER_ACCOUNT', 403, 'This device is linked to a different GateQuest account. Please contact support.', { type: 'ACCOUNT_SWITCH_ATTEMPT' });

    try {
      return await tx.deviceReplacementRequest.create({
        data: {
          userId: user.id,
          oldDeviceId: old.id,
          newDeviceIdentifierHash: device.hash,
          newPublicKeyJwk: device.jwk as unknown as Prisma.InputJsonValue,
          newDeviceName: device.name,
          newDeviceType: device.type,
          newPlatform: device.platform,
          newBrowser: device.browser,
          reason,
          contactNote,
          requestedIp: input.meta.ip ? input.meta.ip.slice(0, 64) : null,
          requestedAt: now()
        }
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw new DomainError('REQUEST_ALREADY_PENDING', 409, 'You already have a replacement request awaiting review.');
      }
      throw error;
    }
  });

  await recordSecurityEvent({
    type: 'DEVICE_REPLACEMENT_REQUESTED',
    userId: user.id,
    accountEmail: user.email,
    attemptedDevice: deviceInfo(device),
    ip: input.meta.ip,
    userAgent: input.meta.userAgent,
    metadata: { requestId: created.id },
    dedupeKey: `DEVICE_REPLACEMENT_REQUESTED:${created.id}`
  });
  await writeAudit({ actorUserId: user.id, targetUserId: user.id, action: 'DEVICE_REPLACEMENT_REQUESTED', resourceType: 'device_replacement_request', resourceId: created.id });
  await notifyUser(user.id, 'DEVICE_REPLACEMENT_REQUESTED', 'Device replacement requested', 'We received a request to replace one of your registered devices. If this was not you, change your password and contact support.');
  return { id: created.id, status: created.status };
}

export async function approveReplacement(
  adminId: string,
  requestId: string,
  input: { verificationMethod: unknown; verificationNote: unknown; decisionNote?: unknown }
) {
  const method = String(input.verificationMethod ?? '') as VerificationMethod;
  if (!VERIFICATION_METHODS.includes(method)) throw new DomainError('INVALID_REQUEST', 400, 'A valid identity verification method is required.');
  const note = typeof input.verificationNote === 'string' ? input.verificationNote.trim() : '';
  if (note.length < 10) throw new DomainError('INVALID_REQUEST', 400, 'Describe how the account owner was verified (at least 10 characters).');

  const result = await prisma.$transaction(async tx => {
    const request = await tx.deviceReplacementRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new DomainError('NOT_FOUND', 404, 'Request not found');
    if (request.userId === adminId) throw new DomainError('SELF_APPROVAL_FORBIDDEN', 403, 'You cannot approve a replacement for your own account.');
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${request.userId} FOR UPDATE`;
    const fresh = await tx.deviceReplacementRequest.findUniqueOrThrow({ where: { id: requestId } });
    if (fresh.status !== 'PENDING') throw new DomainError('ALREADY_DECIDED', 409, 'This request was already decided.');

    const old = await tx.deviceRegistration.findUnique({ where: { id: fresh.oldDeviceId } });
    if (!old || old.status !== 'ACTIVE' || old.userId !== fresh.userId) {
      throw new DomainError('OLD_DEVICE_NOT_ACTIVE', 409, 'The device to replace is no longer active. Reject this request.');
    }
    const at = now();

    // Order matters: free the slot first so the two-device trigger accepts the new registration.
    await tx.deviceRegistration.update({ where: { id: old.id }, data: { status: 'REVOKED', revokedAt: at, revokedReason: 'REPLACED_BY_ADMIN_APPROVAL' } });
    await tx.userSession.updateMany({
      where: { deviceRegistrationId: old.id, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: at, revokedReason: 'DEVICE_REPLACED' }
    });

    let created;
    try {
      created = await tx.deviceRegistration.create({
        data: {
          userId: fresh.userId,
          deviceIdentifierHash: fresh.newDeviceIdentifierHash,
          publicKeyJwk: fresh.newPublicKeyJwk as Prisma.InputJsonValue,
          deviceName: fresh.newDeviceName,
          deviceType: fresh.newDeviceType,
          platform: fresh.newPlatform,
          browser: fresh.newBrowser,
          registeredAt: at
        }
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw new DomainError('DEVICE_BOUND_TO_OTHER_ACCOUNT', 409, 'The new device was linked to another account in the meantime.');
      }
      throw error;
    }

    await tx.deviceReplacementRequest.update({
      where: { id: fresh.id },
      data: {
        status: 'APPROVED',
        reviewedById: adminId,
        reviewedAt: at,
        verificationMethod: method,
        verificationNote: note.slice(0, 500),
        decisionNote: typeof input.decisionNote === 'string' ? input.decisionNote.trim().slice(0, 500) : null
      }
    });
    await writeAudit(
      {
        actorUserId: adminId,
        targetUserId: fresh.userId,
        action: 'DEVICE_REPLACEMENT_APPROVED',
        resourceType: 'device_replacement_request',
        resourceId: fresh.id,
        metadata: { revokedDeviceId: old.id, newDeviceId: created.id, verificationMethod: method }
      },
      tx
    );
    return { userId: fresh.userId, newDeviceId: created.id, revokedDeviceId: old.id };
  });

  await notifyUser(result.userId, 'DEVICE_REPLACEMENT_APPROVED', 'Device replacement approved', 'Your new device is registered. Your trial and Premium dates are unchanged.');
  await recordSecurityEvent({ type: 'DEVICE_REPLACEMENT_APPROVED', userId: result.userId, metadata: { requestId }, dedupeKey: `DEVICE_REPLACEMENT_APPROVED:${requestId}`, severity: 'low' });
  return result;
}

export async function rejectReplacement(adminId: string, requestId: string, input: { decisionNote: unknown }) {
  const note = typeof input.decisionNote === 'string' ? input.decisionNote.trim() : '';
  if (note.length < 5) throw new DomainError('INVALID_REQUEST', 400, 'A reason for rejecting is required.');
  const result = await prisma.$transaction(async tx => {
    const req = await tx.deviceReplacementRequest.findUnique({ where: { id: requestId } });
    if (!req) throw new DomainError('NOT_FOUND', 404, 'Request not found');
    const updated = await tx.deviceReplacementRequest.updateMany({
      where: { id: requestId, status: 'PENDING' },
      data: { status: 'REJECTED', reviewedById: adminId, reviewedAt: now(), decisionNote: note.slice(0, 500) }
    });
    if (updated.count === 0) throw new DomainError('ALREADY_DECIDED', 409, 'This request was already decided.');
    await writeAudit({ actorUserId: adminId, targetUserId: req.userId, action: 'DEVICE_REPLACEMENT_REJECTED', resourceType: 'device_replacement_request', resourceId: requestId, metadata: { note } }, tx);
    return { userId: req.userId };
  });
  await notifyUser(result.userId, 'DEVICE_REPLACEMENT_REJECTED', 'Device replacement not approved', 'Your replacement request was not approved. Contact support for details.');
  return result;
}
