import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';
import { AccessDecision, buildUpsell, checkFeatureAccess } from '../services/access/entitlement';

const STATUS: Record<string, number> = {
  NOT_AUTHENTICATED: 401,
  SESSION_INVALID: 401,
  DEVICE_NOT_REGISTERED: 401,
  ACCOUNT_INACTIVE: 403,
  FEATURE_UNKNOWN: 404,
  FEATURE_DISABLED: 403,
  PREMIUM_REQUIRED: 403
};

/** Single entry point used by routes AND by field-level gating. Memoised per request. */
export async function evaluateAccess(req: AuthRequest, featureKey: string): Promise<AccessDecision> {
  req.accessMemo ??= new Map();
  const hit = req.accessMemo.get(featureKey);
  if (hit) return hit;
  const decision = await checkFeatureAccess(req.auth?.principal ?? {}, featureKey, { entitlement: req.entitlementMemo });
  if (decision.entitlement) req.entitlementMemo = decision.entitlement; // one entitlement query per request, however many features are checked
  req.accessMemo.set(featureKey, decision);
  return decision;
}

export async function canUse(req: AuthRequest, featureKey: string): Promise<boolean> {
  return (await evaluateAccess(req, featureKey)).allowed;
}

export async function denialBody(decision: AccessDecision) {
  return {
    error:
      decision.code === 'PREMIUM_REQUIRED' && decision.trialEnded
        ? 'Your free trial has ended. Upgrade to GateQuest Premium to continue using this feature.'
        : decision.reason,
    code: decision.code,
    feature: decision.feature
      ? { key: decision.feature.key, displayName: decision.feature.displayName, description: decision.feature.description }
      : { key: decision.featureKey },
    trialEnded: decision.trialEnded,
    entitlement: decision.entitlement,
    upsell: decision.code === 'PREMIUM_REQUIRED' ? await buildUpsell() : undefined
  };
}

/**
 * Route guard for premium endpoints. Mount it BEFORE any expensive work (database fan-out, external AI calls):
 *   app.post('/api/ai-tutor/ask', authenticate, requireFeature('ai_tutor.use'), handler)
 */
export const requireFeature = (featureKey: string) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const decision = await evaluateAccess(req, featureKey);
    if (!decision.allowed) {
      return res.status(STATUS[decision.code] ?? 403).json(await denialBody(decision));
    }
    return next();
  } catch (error) {
    return next(error);
  }
};
