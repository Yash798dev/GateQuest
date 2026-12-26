import { Link } from 'react-router-dom';
import { Crown, Lock, Sparkles, Timer } from 'lucide-react';
import { useAccessStore } from '../../store/accessStore';
import { formatDate, formatPrice, formatRemaining } from '../../lib/format';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { cn } from '../../utils/cn';

export function PremiumBadge({ className }: { className?: string }) {
  return (
    <Badge tone="violet" icon={<Crown className="h-3 w-3" />} className={className}>
      Premium
    </Badge>
  );
}

/** Subtle plan indicator for the top bar. Never a popup. */
export function PlanChip() {
  const status = useAccessStore((s) => s.status);
  if (!status) return null;
  const { entitlement } = status;

  if (entitlement.tier === 'ADMIN') return null;
  if (entitlement.tier === 'PREMIUM') {
    return (
      <Link
        to="/app/premium"
        title={`Premium active until ${formatDate(entitlement.premium.expiresAt)}`}
        className="hidden items-center gap-1.5 rounded-full border border-violet/30 bg-violet/10 px-2.5 py-1.5 text-[11.5px] font-semibold text-violet sm:inline-flex"
      >
        <Crown className="h-3.5 w-3.5" /> Premium
      </Link>
    );
  }
  if (entitlement.tier === 'TRIAL') {
    return (
      <Link
        to="/app/premium"
        title="Your full-access trial"
        className="hidden items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-[11.5px] font-semibold text-brand dark:text-primary sm:inline-flex"
      >
        <Timer className="h-3.5 w-3.5" /> Trial · {formatRemaining(entitlement.trial.secondsRemaining)} left
      </Link>
    );
  }
  return (
    <Link
      to="/app/premium"
      className="hidden items-center gap-1.5 rounded-full border border-border bg-surface/70 px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground transition-colors hover:border-primary/50 sm:inline-flex"
    >
      <Sparkles className="h-3.5 w-3.5 text-brand dark:text-primary" /> Free plan · Upgrade
    </Link>
  );
}

const DEFAULT_BENEFITS = ['Detailed explanations and option-by-option reasoning', 'Full-length timed mock exams', 'AI Tutor', 'Advanced performance analytics'];

/**
 * Shown where a premium feature was refused by the server. Free PYQ practice stays open, so this never
 * blocks navigation - it only replaces the locked content.
 */
export function PremiumLock({
  title,
  description,
  benefits = DEFAULT_BENEFITS,
  compact,
  className
}: {
  title: string;
  description?: string;
  benefits?: string[];
  compact?: boolean;
  className?: string;
}) {
  const status = useAccessStore((s) => s.status);
  const plan = status?.plan;
  const trialEnded = status?.entitlement.trial.status === 'EXPIRED';

  return (
    <div className={cn('rounded-2xl border border-violet/25 bg-gradient-to-br from-violet/10 via-card to-card p-5 sm:p-6', className)} role="region" aria-label={`${title} is a Premium feature`}>
      <div className="flex flex-wrap items-center gap-2">
        <PremiumBadge />
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
          <Lock className="h-3 w-3" /> Locked
        </span>
      </div>
      <h3 className="mt-3 font-display text-lg font-bold text-foreground">{title}</h3>
      <p className="mt-1.5 max-w-xl text-[13.5px] leading-6 text-muted-foreground">
        {description ??
          (trialEnded
            ? 'Your free trial has ended. Upgrade to GateQuest Premium to continue using detailed explanations, mock tests and AI Tutor.'
            : 'Upgrade to GateQuest Premium to unlock this feature.')}
      </p>
      {!compact ? (
        <ul className="mt-3 grid gap-1.5 text-[13px] text-foreground sm:grid-cols-2">
          {benefits.map((b) => (
            <li key={b} className="flex items-start gap-2">
              <Sparkles className="mt-1 h-3.5 w-3.5 shrink-0 text-violet" />
              <span>{b}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link to="/app/premium">
          <Button leftIcon={<Crown className="h-4 w-4" />}>
            Upgrade{plan ? ` · ${formatPrice(plan.pricePaise, plan.currency)}` : ''}
          </Button>
        </Link>
        {plan ? <span className="text-xs text-muted-foreground">{plan.durationDays}-day access · one-time payment</span> : null}
      </div>
      <p className="mt-3 text-[11.5px] text-muted-foreground">Previous-year questions, practice and basic answer keys stay free.</p>
    </div>
  );
}

/** Dashboard card: current plan, remaining time, expiry, what is open and what is locked. */
export function PlanStatusCard() {
  const status = useAccessStore((s) => s.status);
  if (!status) return null;
  const { entitlement, features, plan } = status;
  const locked = features.filter((f) => f.accessType === 'PREMIUM' && f.enabled && !f.allowed);
  const open = features.filter((f) => f.accessType === 'PREMIUM' && f.enabled && f.allowed);

  let headline: string;
  let detail: string;
  if (entitlement.tier === 'PREMIUM') {
    headline = 'GateQuest Premium';
    detail = `Active until ${formatDate(entitlement.premium.expiresAt)} (${formatRemaining(entitlement.premium.secondsRemaining)} left).`;
  } else if (entitlement.tier === 'TRIAL') {
    headline = 'Free trial · full access';
    detail = `Your full-access trial ends in ${formatRemaining(entitlement.trial.secondsRemaining)}.`;
  } else if (entitlement.tier === 'ADMIN') {
    headline = 'Administrator';
    detail = 'Full access to every feature.';
  } else if (entitlement.trial.deniedReason) {
    headline = 'Free plan';
    detail = 'A free trial is not available for this account. PYQs and practice remain free.';
  } else {
    headline = 'Free plan';
    detail = 'Your free trial has ended. PYQs, practice and basic answer keys stay free.';
  }

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-display text-[15px] font-bold text-foreground">{headline}</span>
          {entitlement.tier === 'PREMIUM' ? <PremiumBadge /> : null}
        </div>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{detail}</p>
        {entitlement.tier === 'FREE' && locked.length > 0 ? (
          <p className="mt-1 text-[12px] text-muted-foreground">Locked: {locked.map((f) => f.displayName).join(' · ')}</p>
        ) : entitlement.tier === 'TRIAL' ? (
          <p className="mt-1 text-[12px] text-muted-foreground">{open.length} premium features unlocked during your trial.</p>
        ) : null}
      </div>
      {entitlement.tier !== 'ADMIN' && entitlement.tier !== 'PREMIUM' ? (
        <Link to="/app/premium" className="shrink-0">
          <Button size="sm" variant={entitlement.tier === 'FREE' ? 'primary' : 'outline'} leftIcon={<Crown className="h-4 w-4" />}>
            {entitlement.tier === 'FREE' ? `Upgrade · ${formatPrice(plan.pricePaise, plan.currency)}` : 'See Premium'}
          </Button>
        </Link>
      ) : null}
    </div>
  );
}
