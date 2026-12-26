import prisma from '../../config/database';
import { now as clockNow } from '../clock';
import { FeatureDefinition, getFeature, getFeatures } from './featureRegistry';
import { getActivePlan } from './settings';

export type AccessTier = 'ADMIN' | 'PREMIUM' | 'TRIAL' | 'FREE';
export type TrialState = 'NOT_STARTED' | 'ACTIVE' | 'EXPIRED';

export interface EntitlementSnapshot {
  tier: AccessTier;
  trial: {
    status: TrialState;
    startedAt: string | null;
    endsAt: string | null;
    secondsRemaining: number;
    deniedReason: string | null;
  };
  premium: {
    active: boolean;
    startedAt: string | null;
    expiresAt: string | null;
    secondsRemaining: number;
  };
}

export interface SubscriptionRow {
  trialStatus: string;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  trialDeniedReason: string | null;
  premiumStartedAt: Date | null;
  premiumExpiresAt: Date | null;
}

const secondsUntil = (target: Date | null, now: Date) =>
  target ? Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000)) : 0;

/** Pure function: every decision is derived from timestamps, never from a cached "status" flag or a job. */
export function computeEntitlement(
  sub: SubscriptionRow | null,
  user: { isAdmin: boolean },
  now: Date = clockNow()
): EntitlementSnapshot {
  const trialActive = Boolean(sub?.trialStartedAt && sub?.trialEndsAt && sub.trialStartedAt <= now && sub.trialEndsAt > now);
  const trialStatus: TrialState = !sub?.trialStartedAt ? 'NOT_STARTED' : trialActive ? 'ACTIVE' : 'EXPIRED';
  const premiumActive = Boolean(sub?.premiumExpiresAt && sub.premiumExpiresAt > now);

  const tier: AccessTier = user.isAdmin ? 'ADMIN' : premiumActive ? 'PREMIUM' : trialActive ? 'TRIAL' : 'FREE';
  return {
    tier,
    trial: {
      status: trialStatus,
      startedAt: sub?.trialStartedAt?.toISOString() ?? null,
      endsAt: sub?.trialEndsAt?.toISOString() ?? null,
      secondsRemaining: trialActive ? secondsUntil(sub!.trialEndsAt, now) : 0,
      deniedReason: sub?.trialDeniedReason ?? null
    },
    premium: {
      active: premiumActive,
      startedAt: sub?.premiumStartedAt?.toISOString() ?? null,
      expiresAt: sub?.premiumExpiresAt?.toISOString() ?? null,
      secondsRemaining: premiumActive ? secondsUntil(sub!.premiumExpiresAt, now) : 0
    }
  };
}

export async function loadEntitlement(userId: string, isAdmin: boolean, now: Date = clockNow()): Promise<EntitlementSnapshot> {
  const sub = await prisma.userSubscription.findUnique({ where: { userId } });
  const snapshot = computeEntitlement(sub, { isAdmin }, now);
  // Opportunistic bookkeeping only: enforcement never depends on this write.
  if (sub && sub.trialStatus !== snapshot.trial.status && snapshot.trial.status === 'EXPIRED') {
    prisma.userSubscription
      .updateMany({ where: { userId, trialStatus: 'ACTIVE' }, data: { trialStatus: 'EXPIRED' } })
      .catch(() => undefined);
  }
  return snapshot;
}

// ---------------------------------------------------------------------------------------
// Central authorization
// ---------------------------------------------------------------------------------------

export interface Principal {
  user?: { id: string; isActive: boolean; isAdmin: boolean } | null;
  session?: { id: string; userId: string; deviceRegistrationId: string; status: string; expiresAt: Date } | null;
  device?: { id: string; userId: string; status: string } | null;
}

export type AccessCode =
  | 'ALLOWED'
  | 'NOT_AUTHENTICATED'
  | 'SESSION_INVALID'
  | 'DEVICE_NOT_REGISTERED'
  | 'ACCOUNT_INACTIVE'
  | 'FEATURE_UNKNOWN'
  | 'FEATURE_DISABLED'
  | 'PREMIUM_REQUIRED';

export interface AccessDecision {
  allowed: boolean;
  code: AccessCode;
  reason: string;
  featureKey: string;
  feature: FeatureDefinition | null;
  entitlement: EntitlementSnapshot | null;
  /** true when the user had a trial and it has ended (drives the upgrade copy). */
  trialEnded: boolean;
}

function deny(code: AccessCode, reason: string, featureKey: string, feature: FeatureDefinition | null = null, entitlement: EntitlementSnapshot | null = null): AccessDecision {
  return {
    allowed: false,
    code,
    reason,
    featureKey,
    feature,
    entitlement,
    trialEnded: entitlement?.trial.status === 'EXPIRED'
  };
}

/**
 * THE authorization function for features. Order (fail closed at every step):
 *   1 authentication  2 session  3 registered device  4 account status
 *   5 trial  6 premium  7 feature classification  8 allow / deny
 * Steps 1-4 are validated here from the objects the auth middleware loaded from the database,
 * so a caller can never reach the premium logic with a revoked session or unregistered device.
 */
export async function checkFeatureAccess(
  principal: Principal,
  featureKey: string,
  opts: { now?: Date; entitlement?: EntitlementSnapshot } = {}
): Promise<AccessDecision> {
  const now = opts.now ?? clockNow();
  const { user, session, device } = principal;

  if (!user || !session) return deny('NOT_AUTHENTICATED', 'Authentication required', featureKey);
  if (session.userId !== user.id || session.status !== 'ACTIVE' || session.expiresAt <= now) {
    return deny('SESSION_INVALID', 'This session is no longer active', featureKey);
  }
  if (!device || device.id !== session.deviceRegistrationId || device.userId !== user.id || device.status !== 'ACTIVE') {
    return deny('DEVICE_NOT_REGISTERED', 'This device is not registered for the account', featureKey);
  }
  if (!user.isActive) return deny('ACCOUNT_INACTIVE', 'Account is not active', featureKey);

  const feature = await getFeature(featureKey);
  if (!feature) return deny('FEATURE_UNKNOWN', 'Unknown feature', featureKey);
  if (!feature.isEnabled) return deny('FEATURE_DISABLED', `${feature.displayName} is not currently available`, featureKey, feature);

  if (feature.accessType === 'FREE') {
    return { allowed: true, code: 'ALLOWED', reason: 'Free feature', featureKey, feature, entitlement: null, trialEnded: false };
  }

  const entitlement = opts.entitlement ?? (await loadEntitlement(user.id, user.isAdmin, now));
  const allowed =
    entitlement.tier === 'ADMIN' ||
    (entitlement.tier === 'PREMIUM' && feature.premiumEnabled) ||
    (entitlement.tier === 'TRIAL' && feature.trialEnabled);

  if (!allowed) {
    return deny('PREMIUM_REQUIRED', `${feature.displayName} requires GateQuest Premium`, featureKey, feature, entitlement);
  }
  return { allowed: true, code: 'ALLOWED', reason: `Allowed via ${entitlement.tier}`, featureKey, feature, entitlement, trialEnded: false };
}

/** What the UI needs: every feature with whether *this* user may use it right now. */
export async function describeFeatureAccess(entitlement: EntitlementSnapshot): Promise<
  Array<{ key: string; displayName: string; description: string; accessType: string; allowed: boolean; enabled: boolean }>
> {
  const features = await getFeatures();
  return Array.from(features.values()).map(f => {
    const allowed =
      f.isEnabled &&
      (f.accessType === 'FREE' ||
        entitlement.tier === 'ADMIN' ||
        (entitlement.tier === 'PREMIUM' && f.premiumEnabled) ||
        (entitlement.tier === 'TRIAL' && f.trialEnabled));
    return { key: f.key, displayName: f.displayName, description: f.description, accessType: f.accessType, allowed, enabled: f.isEnabled };
  });
}

export async function buildUpsell() {
  const plan = await getActivePlan();
  return { planName: plan.name, pricePaise: plan.pricePaise, currency: plan.currency, durationDays: plan.durationDays };
}
