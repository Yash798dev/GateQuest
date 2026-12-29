import crypto from 'crypto';
import config from '../../config/env';

/** Unsubscribe links must work without signing in, and must not be guessable. */
const sign = (userId: string) => crypto.createHmac('sha256', config.jwtSecret).update(`gq-unsubscribe|${userId}`).digest('base64url');

export const unsubscribeToken = (userId: string) => `${userId}.${sign(userId)}`;

export function readUnsubscribeToken(token: unknown): string | null {
  const [userId, signature] = String(token ?? '').split('.');
  if (!userId || !signature) return null;
  const expected = sign(userId);
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  return userId;
}
