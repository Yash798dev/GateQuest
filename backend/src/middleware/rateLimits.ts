import { Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import config from '../config/env';
import { AuthRequest } from './auth';

const skip = () => config.nodeEnv === 'test' && process.env.ENABLE_RATE_LIMIT_TESTS !== 'true';
const tooMany = (error: string) => ({ error, code: 'RATE_LIMITED' });
const bodyEmail = (req: any) => String(req.body?.email ?? '').trim().toLowerCase().slice(0, 120);

/** Credential stuffing / brute force: per IP and per (IP + email). */
export const authIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, skip,
  message: tooMany('Too many sign-in attempts. Please try again in a few minutes.')
});
export const loginAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, skip,
  keyGenerator: req => `${req.ip}|${bodyEmail(req)}`,
  message: tooMany('Too many attempts for this account. Please try again in a few minutes.')
});
/** New-account creation per IP (cheap trial-farming brake). */
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, skip,
  message: tooMany('Too many accounts created from this network. Please try again later.')
});
export const challengeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false, skip,
  message: tooMany('Too many requests. Please slow down.')
});
export const replacementLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, skip,
  keyGenerator: req => `${req.ip}|${bodyEmail(req)}`,
  message: tooMany('Too many device replacement attempts. Please try again later.')
});

const byUser = (req: any) => req.userId || req.ip;
export const orderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false, skip, keyGenerator: byUser,
  message: tooMany('Too many payment attempts. Please try again later.')
});
export const paymentVerifyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, skip, keyGenerator: byUser,
  message: tooMany('Too many payment verification requests. Please try again later.')
});
export const feedbackLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, skip, keyGenerator: byUser,
  message: tooMany('You have sent a lot of feedback this hour. Please try again later.')
});
export const videoFeedbackLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, skip, keyGenerator: byUser,
  message: tooMany('You have sent a lot of video feedback this hour. Please try again later.')
});
export const aiHourlyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: config.aiTutorMaxPerHour, standardHeaders: true, legacyHeaders: false, skip, keyGenerator: byUser,
  message: tooMany('You have reached the hourly AI Tutor limit. Please try again later.')
});

const inFlight = new Map<string, number>();
/** Caps simultaneous paid-AI calls per user. Always released, even when the handler throws or the client disconnects. */
export const aiConcurrencyLimiter = (req: AuthRequest, res: Response, next: NextFunction) => {
  const key = req.userId!;
  const current = inFlight.get(key) ?? 0;
  if (current >= config.aiTutorMaxConcurrent) {
    return res.status(429).json(tooMany('Please wait for your previous AI Tutor request to finish.'));
  }
  inFlight.set(key, current + 1);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    const left = (inFlight.get(key) ?? 1) - 1;
    if (left <= 0) inFlight.delete(key);
    else inFlight.set(key, left);
  };
  res.on('finish', release);
  res.on('close', release);
  return next();
};

/** Generous (Razorpay retries bursts) but stops an anonymous flood from hammering the database. */
export const webhookLimiter = rateLimit({
  windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false, skip,
  message: { error: 'Too many webhook requests' }
});
