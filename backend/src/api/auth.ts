import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import crypto, { randomUUID } from 'crypto';
import prisma from '../config/database';
import config from '../config/env';
import { AuthRequest, resolveAuth } from '../middleware/auth';
import { getLevelProgress } from '../services/gamification';
import { canonicalizeEmail } from '../utils/email';
import { isDepartmentCode } from '../services/department';
import { latestDepartmentRequest, requestDepartmentChange } from '../services/departmentRequests';
import { DeviceProofError, issueChallenge, verifyDeviceProof } from '../services/security/deviceCrypto';
import { DomainError, RequestMeta, listDevices, revokeAllSessionsForUser, revokeSession, runEstablish } from '../services/security/deviceAuth';
import { recordSecurityEvent } from '../services/security/events';
import { loadEntitlement } from '../services/access/entitlement';

const requestMeta = (req: Request): RequestMeta => ({ ip: req.ip, userAgent: req.get('user-agent') || undefined });

function sendDomainError(res: Response, error: DomainError) {
  return res.status(error.status).json({ error: error.message, code: error.code, ...(error.publicExtra ?? {}) });
}

async function sessionPayload(user: any, established: { token: string; deviceId: string; deviceIsNew: boolean; trial: string }) {
  const entitlement = await loadEntitlement(user.id, user.isAdmin);
  const devices = await listDevices(user.id);
  return {
    token: established.token,
    user: publicUser(user),
    entitlement,
    device: { id: established.deviceId, isNew: established.deviceIsNew, slotsUsed: devices.used, slotLimit: devices.limit },
    trialOutcome: established.trial
  };
}

/** Issues a short-lived challenge the browser signs with its device key. */
export const deviceChallenge = (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json(issueChallenge());
};

function publicUser(user: any) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    targetExamYear: user.targetExamYear,
    targetDepartment: user.targetDepartment,
    isVerified: user.isVerified,
    isAdmin: user.isAdmin,
    createdAt: user.createdAt,
    progress: user.progress
      ? {
          totalXP: user.progress.totalXp,
          currentLevel: user.progress.currentLevel,
          currentStreak: user.progress.currentStreak,
          longestStreak: user.progress.longestStreak,
          questionsAnswered: user.progress.questionsAnswered,
          questionsCorrect: user.progress.questionsCorrect,
          mockTestsTaken: user.progress.mockTestsTaken,
          level: getLevelProgress(user.progress.totalXp)
        }
      : null
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const register = async (req: Request, res: Response) => {
  try {
    const { email, password, fullName, displayName, targetExamYear, targetDepartment } = req.body;

    if (!email || !password || !fullName) {
      return res.status(400).json({ error: 'Email, password and full name are required' });
    }
    if (!EMAIL_RE.test(String(email))) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    if (String(fullName).trim().length < 2) {
      return res.status(400).json({ error: 'Please enter your full name' });
    }

    if (!isDepartmentCode(targetDepartment)) {
      return res.status(400).json({ error: 'Please select your department', code: 'DEPARTMENT_REQUIRED' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const canonical = canonicalizeEmail(normalizedEmail);
    const existing = await prisma.user.findFirst({
      where: { OR: [{ email: normalizedEmail }, { canonicalEmail: canonical }] },
      select: { id: true }
    });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists', code: 'EMAIL_EXISTS' });
    }

    let device;
    try {
      device = verifyDeviceProof(req.body.device, 'register', normalizedEmail);
    } catch (error) {
      if (error instanceof DeviceProofError) return res.status(400).json({ error: error.message, code: 'INVALID_DEVICE_PROOF' });
      throw error;
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const isAdmin = adminEmail !== '' && normalizedEmail === adminEmail;
    const userId = randomUUID();

    // One transaction: create the account, register the device, open the session, start the trial.
    // If the device is refused (e.g. already linked to another account) the account is NOT created.
    const established = await runEstablish(
      { userId, email: normalizedEmail, isAdmin, device, meta: requestMeta(req) },
      async tx => {
        await tx.user.create({
          data: {
            id: userId,
            email: normalizedEmail,
            canonicalEmail: canonical,
            passwordHash,
            fullName: String(fullName).trim(),
            displayName: (displayName && String(displayName).trim()) || String(fullName).trim(),
            targetExamYear: targetExamYear ? Number(targetExamYear) : null,
            targetDepartment,
            isAdmin,
            progress: { create: {} }
          }
        });
      }
    );

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { progress: true } });
    return res.status(201).json(await sessionPayload(user, established));
  } catch (error) {
    if (error instanceof DomainError) return sendDomainError(res, error);
    if ((error as { code?: string }).code === 'P2002') {
      return res.status(409).json({ error: 'An account with this email already exists', code: 'EMAIL_EXISTS' });
    }
    console.error('Error registering user:', error);
    return res.status(500).json({ error: 'Failed to create account' });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { progress: true }
    });

    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const valid = await bcrypt.compare(String(password), user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Password is correct; now the device must prove it holds its registered key.
    let device;
    try {
      device = verifyDeviceProof(req.body.device, 'login', normalizedEmail);
    } catch (error) {
      if (error instanceof DeviceProofError) {
        await recordSecurityEvent({
          type: 'INVALID_DEVICE_PROOF',
          userId: user.id,
          accountEmail: user.email,
          ip: req.ip,
          userAgent: req.get('user-agent'),
          metadata: { reason: error.message }
        });
        return res.status(400).json({ error: error.message, code: 'INVALID_DEVICE_PROOF' });
      }
      throw error;
    }

    const established = await runEstablish({ userId: user.id, email: user.email, isAdmin: user.isAdmin, device, meta: requestMeta(req) });
    return res.json(await sessionPayload(user, established));
  } catch (error) {
    if (error instanceof DomainError) return sendDomainError(res, error);
    console.error('Error logging in:', error);
    return res.status(500).json({ error: 'Failed to log in' });
  }
};

export const getMe = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      include: { progress: true }
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({
      ...publicUser(user),
      entitlement: await loadEntitlement(user.id, user.isAdmin),
      departmentRequest: await latestDepartmentRequest(user.id)
    });
  } catch (error) {
    console.error('Error fetching profile:', error);
    return res.status(500).json({ error: 'Failed to fetch profile' });
  }
};

export const updateProfile = async (req: AuthRequest, res: Response) => {
  try {
    const { displayName, fullName, avatarUrl, targetExamYear, targetDepartment, dateOfBirth } = req.body;
    if (targetDepartment && !isDepartmentCode(targetDepartment)) {
      return res.status(400).json({ error: 'Unknown department', code: 'DEPARTMENT_INVALID' });
    }

    if (fullName !== undefined && String(fullName).trim().length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters' });
    }
    if (displayName !== undefined && String(displayName).trim().length < 2) {
      return res.status(400).json({ error: 'Display name must be at least 2 characters' });
    }
    if (avatarUrl !== undefined && avatarUrl && !/^https?:\/\//i.test(String(avatarUrl))) {
      return res.status(400).json({ error: 'Avatar URL must start with http:// or https://' });
    }

    // The department is never written here: a different one only opens a request for an administrator.
    if (targetDepartment) await requestDepartmentChange(req.userId!, targetDepartment);

    const user = await prisma.user.update({
      where: { id: req.userId },
      data: {
        ...(displayName !== undefined && { displayName: String(displayName).trim() }),
        ...(fullName !== undefined && { fullName: String(fullName).trim() }),
        ...(avatarUrl !== undefined && { avatarUrl: avatarUrl ? String(avatarUrl).trim() : null }),
        ...(targetExamYear !== undefined && { targetExamYear: targetExamYear ? Number(targetExamYear) : null }),
        ...(dateOfBirth !== undefined && { dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null })
      },
      include: { progress: true }
    });

    return res.json({ ...publicUser(user), departmentRequest: await latestDepartmentRequest(user.id) });
  } catch (error) {
    console.error('Error updating profile:', error);
    return res.status(500).json({ error: 'Failed to update profile' });
  }
};

export const changePassword = async (req: AuthRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new password are required' });
    }
    if (String(newPassword).length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const valid = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!valid) return res.status(400).json({ error: 'Current password is incorrect' });

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(String(newPassword), 10) }
    });
    return res.json({ success: true });
  } catch (error) {
    console.error('Error changing password:', error);
    return res.status(500).json({ error: 'Failed to change password' });
  }
};

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

export const forgotPassword = async (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const user = await prisma.user.findUnique({ where: { email: String(email).trim().toLowerCase() } });
    const genericMessage = 'If an account exists for that email, a password reset link has been created.';
    if (!user) return res.json({ message: genericMessage });

    const token = crypto.randomBytes(32).toString('hex');
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000)
      }
    });

    // Email delivery is not configured in this deployment. In non-production
    // environments the reset token is returned so the flow can be completed and tested.
    if (config.nodeEnv !== 'production') {
      return res.json({ message: genericMessage, devResetToken: token });
    }
    return res.json({ message: genericMessage });
  } catch (error) {
    console.error('Error creating password reset:', error);
    return res.status(500).json({ error: 'Failed to process password reset' });
  }
};

export const resetPassword = async (req: Request, res: Response) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) return res.status(400).json({ error: 'Reset token and new password are required' });
    if (String(newPassword).length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }

    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(String(token)) } });
    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
      return res.status(400).json({ error: 'This reset link is invalid or has expired' });
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash: await bcrypt.hash(String(newPassword), 10) }
      }),
      prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() }
      }),
      prisma.passwordResetToken.updateMany({
        where: { userId: record.userId, usedAt: null, id: { not: record.id } },
        data: { usedAt: new Date() }
      })
    ]);
    await revokeAllSessionsForUser(record.userId, 'PASSWORD_RESET');

    return res.json({ success: true, message: 'Password updated. You can now sign in.' });
  } catch (error) {
    console.error('Error resetting password:', error);
    return res.status(500).json({ error: 'Failed to reset password' });
  }
};

/** Revokes the server-side session so the token (and any stolen copy) stops working immediately. Always succeeds. */
export const logout = async (req: AuthRequest, res: Response) => {
  try {
    const resolved = await resolveAuth(req);
    await revokeSession(resolved.sessionId, 'USER_LOGOUT');
    const pushToken = String(req.body?.pushToken ?? '');
    if (pushToken) {
      await prisma.pushSubscription.updateMany({
        where: { token: pushToken, userId: resolved.principal.user.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'LOGOUT' }
      });
    }
  } catch {
    // Already invalid or missing token: nothing to revoke.
  }
  return res.json({ success: true });
};
