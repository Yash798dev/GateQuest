import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BadgeCheck, CheckCircle2, Clock, CreditCard, Crown, Loader2, RefreshCw, ShieldCheck, WifiOff, X, XCircle } from 'lucide-react';
import { api, ApiError, errorCode, getErrorMessage } from '../lib/api';
import { openCheckout } from '../lib/razorpay';
import type { PaymentRecord } from '../lib/types';
import { formatDate, formatDateTime, formatPrice, formatRemaining } from '../lib/format';
import { useAccessStore } from '../store/accessStore';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { InlineNotice, PageSkeleton } from '../components/ui/Feedback';
import { PremiumBadge } from '../components/premium/PremiumUI';
import { cn } from '../utils/cn';

type Phase = 'idle' | 'creating' | 'checkout' | 'verifying' | 'success' | 'failed' | 'cancelled' | 'pending' | 'network' | 'unavailable';

interface PendingClaim {
  orderId: string;
  paymentId: string;
  signature: string;
}

const PENDING_KEY = 'gq-pending-order';

const STATUS_TONE: Record<PaymentRecord['status'], 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = {
  PAID: 'success',
  CREATED: 'neutral',
  PENDING_VERIFICATION: 'warning',
  FAILED: 'danger',
  EXPIRED: 'neutral',
  REFUNDED: 'info'
};
const STATUS_LABEL: Record<PaymentRecord['status'], string> = {
  PAID: 'Paid',
  CREATED: 'Not completed',
  PENDING_VERIFICATION: 'Verifying',
  FAILED: 'Failed',
  EXPIRED: 'Expired',
  REFUNDED: 'Refunded'
};

export default function Premium() {
  const status = useAccessStore((s) => s.status);
  const refresh = useAccessStore((s) => s.refresh);
  const [phase, setPhase] = useState<Phase>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const claim = useRef<PendingClaim | null>(null);
  const orderRef = useRef<string | null>(null);
  const pollTimer = useRef<number | null>(null);

  const loadPayments = useCallback(async () => {
    try {
      setPayments((await api.get<{ payments: PaymentRecord[] }>('/billing/payments')).payments);
    } catch {
      /* history is non-critical */
    }
  }, []);

  const finish = useCallback(
    async (next: Phase, text: string | null = null) => {
      setPhase(next);
      setMessage(text);
      if (next === 'success' || next === 'failed' || next === 'cancelled') {
        sessionStorage.removeItem(PENDING_KEY);
        claim.current = null;
      }
      await Promise.all([refresh(), loadPayments()]);
    },
    [refresh, loadPayments]
  );

  const applySettlement = useCallback(
    async (res: { status: string; payment?: PaymentRecord }) => {
      if (res.status === 'PAID') return finish('success');
      if (res.status === 'FAILED') return finish('failed', res.payment?.failureReason || 'The payment did not go through. You have not been charged.');
      if (res.status === 'MISMATCH') {
        return finish('failed', 'We could not match this payment to your order. If money was deducted, it will be reconciled or refunded - contact support with your order id.');
      }
      if (res.status === 'CREATED') return finish('cancelled', 'No payment was received for this order.');
      return finish('pending');
    },
    [finish]
  );

  const reconcile = useCallback(
    async (orderId: string) => {
      try {
        const res = await api.post<{ status: string; payment: PaymentRecord }>(`/billing/orders/${encodeURIComponent(orderId)}/reconcile`);
        await applySettlement(res);
        return res.status;
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) setPhase('network');
        else await finish('failed', getErrorMessage(error));
        return 'ERROR';
      }
    },
    [applySettlement, finish]
  );

  const verify = useCallback(
    async (c: PendingClaim) => {
      claim.current = c;
      setPhase('verifying');
      try {
        const res = await api.post<{ status: string; payment: PaymentRecord }>('/billing/verify', {
          razorpay_order_id: c.orderId,
          razorpay_payment_id: c.paymentId,
          razorpay_signature: c.signature
        });
        await applySettlement(res);
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) setPhase('network');
        else if (errorCode(error) === 'INVALID_SIGNATURE') await finish('failed', getErrorMessage(error));
        else await finish('failed', getErrorMessage(error));
      }
    },
    [applySettlement, finish]
  );

  // While Razorpay is still confirming, poll the server a few times (it asks Razorpay; we never guess).
  useEffect(() => {
    if (phase !== 'pending' || !orderRef.current) return;
    let tries = 0;
    pollTimer.current = window.setInterval(async () => {
      tries += 1;
      const result = await reconcile(orderRef.current!);
      if (result === 'PAID' || result === 'FAILED' || tries >= 8) {
        if (pollTimer.current) window.clearInterval(pollTimer.current);
      }
    }, 5000);
    return () => {
      if (pollTimer.current) window.clearInterval(pollTimer.current);
    };
  }, [phase, reconcile]);

  // Browser refresh / returning later: recover an order that was in flight.
  useEffect(() => {
    void loadPayments();
    const saved = sessionStorage.getItem(PENDING_KEY);
    if (saved) {
      orderRef.current = saved;
      setPhase('verifying');
      void reconcile(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startCheckout = async () => {
    if (phase === 'creating' || phase === 'checkout' || phase === 'verifying') return; // duplicate clicks
    setMessage(null);
    setPhase('creating');
    try {
      const order = await api.post<{ orderId: string; amountPaise: number; currency: string; keyId?: string; name: string; description: string; prefill: { name: string; email: string } }>('/billing/orders');
      orderRef.current = order.orderId;
      sessionStorage.setItem(PENDING_KEY, order.orderId);
      setPhase('checkout');
      await openCheckout(order, {
        onPaid: (r) => void verify({ orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
        onDismiss: () => {
          // Closed the window: a payment may still have gone through, so ask the server before declaring "cancelled".
          setPhase((p) => (p === 'checkout' ? 'verifying' : p));
          void reconcile(order.orderId);
        },
        onFailed: (reason) => void finish('failed', reason)
      });
    } catch (error) {
      const code = errorCode(error);
      if (code === 'PAYMENTS_NOT_CONFIGURED') await finish('unavailable', 'Online payments are not available yet. Please try again later.');
      else if (code === 'PAYMENT_PENDING') {
        // A previous payment is still being confirmed: show that instead of letting the user pay twice.
        const pendingOrder = (error as ApiError).data?.orderId as string | undefined;
        if (pendingOrder) {
          orderRef.current = pendingOrder;
          sessionStorage.setItem(PENDING_KEY, pendingOrder);
        }
        setPhase('pending');
      } else if (code === 'ALREADY_PREMIUM') {
        await refresh();
        setPhase('idle');
        setMessage(getErrorMessage(error));
      } else if (error instanceof ApiError && error.status === 0) setPhase('network');
      else await finish('failed', getErrorMessage(error, 'Could not start checkout.'));
    }
  };

  if (!status) return <PageSkeleton />;
  const { entitlement, plan, features, paymentsEnabled } = status;
  const premiumActive = entitlement.premium.active;
  const renewalOpen = premiumActive && entitlement.premium.secondsRemaining <= status.renewalWindowDays * 86400;
  const busy = phase === 'creating' || phase === 'checkout' || phase === 'verifying';

  const free = features.filter((f) => f.accessType === 'FREE' && f.enabled);
  const premium = features.filter((f) => f.accessType === 'PREMIUM' && f.enabled);

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        eyebrow={<><Crown className="h-3.5 w-3.5" /> Premium</>}
        title="GateQuest Premium"
        description="Practise PYQs for free, forever. Upgrade for explanations, mock exams, the AI Tutor and advanced analytics."
      />

      <PaymentStateBanner phase={phase} message={message} onRetry={() => void startCheckout()} onRetryVerify={() => claim.current && void verify(claim.current)} onCheck={() => orderRef.current && void reconcile(orderRef.current)} expiresAt={entitlement.premium.expiresAt} />

      <div className="grid gap-5 lg:grid-cols-5">
        {/* ---------- Plan + CTA ---------- */}
        <Card className="lg:col-span-2">
          <CardHeader title={plan.name} description={`${plan.durationDays} days of full access`} icon={<Crown className="h-4 w-4" />} action={<PremiumBadge />} />
          <CardBody>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-4xl font-extrabold tracking-tight text-foreground">{formatPrice(plan.pricePaise, plan.currency)}</span>
              <span className="text-sm text-muted-foreground">one-time · {plan.durationDays}-day validity</span>
            </div>
            <p className="mt-1 text-[12.5px] text-muted-foreground">No auto-renewal. You are never charged again unless you choose to renew.</p>

            <ul className="mt-4 space-y-2">
              {premium.map((f) => (
                <li key={f.key} className="flex items-start gap-2 text-[13.5px] text-foreground">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  <span>{f.displayName}</span>
                </li>
              ))}
            </ul>

            <div className="mt-5 space-y-2">
              {!paymentsEnabled ? (
                <InlineNotice tone="warning" title="Payments are not live yet">The checkout is not configured on this server. Everything free keeps working.</InlineNotice>
              ) : premiumActive && !renewalOpen ? (
                <InlineNotice tone="success" title="You are already Premium" icon={<BadgeCheck className="h-4 w-4" />}>
                  Active until {formatDate(entitlement.premium.expiresAt)}. Renewal opens {status.renewalWindowDays} days before expiry, and renewing adds to your remaining time.
                </InlineNotice>
              ) : (
                <Button className="w-full" size="lg" loading={busy} disabled={busy || phase === 'success'} onClick={() => void startCheckout()} leftIcon={<CreditCard className="h-4 w-4" />}>
                  {premiumActive ? 'Renew' : 'Upgrade'} · {formatPrice(plan.pricePaise, plan.currency)}
                </Button>
              )}
              <p className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5" /> Secure payment by Razorpay. UPI, cards, netbanking and wallets as available. We never see your card details.
              </p>
            </div>
          </CardBody>
        </Card>

        {/* ---------- Current access + comparison ---------- */}
        <div className="space-y-5 lg:col-span-3">
          <Card>
            <CardHeader title="Your access" icon={<BadgeCheck className="h-4 w-4" />} description="Decided by the server, never by this page." />
            <CardBody className="grid gap-3 sm:grid-cols-3">
              <Stat label="Current plan" value={entitlement.tier === 'PREMIUM' ? 'Premium' : entitlement.tier === 'TRIAL' ? 'Free trial' : entitlement.tier === 'ADMIN' ? 'Administrator' : 'Free'} />
              <Stat
                label={entitlement.tier === 'PREMIUM' ? 'Premium expires' : 'Trial'}
                value={
                  entitlement.tier === 'PREMIUM'
                    ? formatDate(entitlement.premium.expiresAt)
                    : entitlement.tier === 'TRIAL'
                      ? `${formatRemaining(entitlement.trial.secondsRemaining)} left`
                      : entitlement.trial.deniedReason
                        ? 'Not available'
                        : entitlement.trial.status === 'EXPIRED'
                          ? `Ended ${formatDate(entitlement.trial.endsAt)}`
                          : '—'
                }
              />
              <Stat label="Devices" value={`${status.devices.used}/${status.devices.limit} registered`} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Free vs Premium" icon={<Crown className="h-4 w-4" />} />
            <CardBody className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 pr-3 font-semibold">Feature</th>
                    <th className="px-3 py-2 text-center font-semibold">Free</th>
                    <th className="px-3 py-2 text-center font-semibold">Premium</th>
                  </tr>
                </thead>
                <tbody>
                  {[...free, ...premium].map((f) => (
                    <tr key={f.key} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-foreground">{f.displayName}</p>
                        <p className="text-[12px] text-muted-foreground">{f.description}</p>
                      </td>
                      <td className="px-3 text-center">{f.accessType === 'FREE' ? <CheckCircle2 className="mx-auto h-4 w-4 text-success" aria-label="Included" /> : <X className="mx-auto h-4 w-4 text-muted-foreground/60" aria-label="Not included" />}</td>
                      <td className="px-3 text-center"><CheckCircle2 className="mx-auto h-4 w-4 text-success" aria-label="Included" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardBody>
          </Card>
        </div>
      </div>

      {/* ---------- History ---------- */}
      <Card>
        <CardHeader title="Payment history" icon={<CreditCard className="h-4 w-4" />} action={<Button variant="ghost" size="sm" onClick={() => void loadPayments()} leftIcon={<RefreshCw className="h-4 w-4" />}>Refresh</Button>} />
        <CardBody className="overflow-x-auto">
          {payments.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-muted-foreground">No payments yet.</p>
          ) : (
            <table className="w-full min-w-[560px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-3 font-semibold">Date</th>
                  <th className="px-3 py-2 font-semibold">Amount</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Premium period</th>
                  <th className="px-3 py-2 font-semibold">Order</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-3 text-muted-foreground">{formatDateTime(p.createdAt)}</td>
                    <td className="px-3 font-medium text-foreground">{formatPrice(p.amountPaise, p.currency)}</td>
                    <td className="px-3"><Badge tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Badge></td>
                    <td className="px-3 text-muted-foreground">{p.premiumFrom ? `${formatDate(p.premiumFrom)} → ${formatDate(p.premiumUntil)}` : '—'}</td>
                    <td className="px-3 font-mono text-[11.5px] text-muted-foreground">{p.orderId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>

      <p className="text-center text-[12px] text-muted-foreground">
        Need help with a payment? Keep your order id handy and contact GateQuest support. <Link to="/app/devices" className="text-brand hover:underline dark:text-primary">Manage devices</Link>
      </p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface/50 px-3.5 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-[15px] font-semibold text-foreground">{value}</p>
    </div>
  );
}

function PaymentStateBanner({
  phase,
  message,
  onRetry,
  onRetryVerify,
  onCheck,
  expiresAt
}: {
  phase: Phase;
  message: string | null;
  onRetry: () => void;
  onRetryVerify: () => void;
  onCheck: () => void;
  expiresAt: string | null;
}) {
  if (phase === 'idle') return message ? <InlineNotice tone="info">{message}</InlineNotice> : null;

  const base = 'flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5';
  if (phase === 'creating' || phase === 'checkout' || phase === 'verifying') {
    return (
      <div className={cn(base, 'border-primary/30 bg-primary/8')} role="status" aria-live="polite">
        <div className="flex items-center gap-3">
          <Loader2 className="h-5 w-5 animate-spin text-brand dark:text-primary" />
          <div>
            <p className="font-semibold text-foreground">{phase === 'creating' ? 'Preparing secure checkout…' : phase === 'checkout' ? 'Complete your payment in the Razorpay window' : 'Verifying your payment…'}</p>
            <p className="text-[12.5px] text-muted-foreground">Please do not close this page. Premium unlocks only after our server confirms the payment.</p>
          </div>
        </div>
      </div>
    );
  }
  if (phase === 'success') {
    return (
      <div className={cn(base, 'border-success/30 bg-success/10')} role="status">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="h-6 w-6 text-success" />
          <div>
            <p className="font-semibold text-foreground">Payment verified — Premium is active</p>
            <p className="text-[12.5px] text-muted-foreground">Enjoy full access until {formatDate(expiresAt)}. A receipt is in your payment history.</p>
          </div>
        </div>
        <Link to="/app/mock-tests"><Button variant="success" size="sm">Start a mock test</Button></Link>
      </div>
    );
  }
  if (phase === 'pending') {
    return (
      <div className={cn(base, 'border-warning/30 bg-warning/10')} role="status">
        <div className="flex items-center gap-3">
          <Clock className="h-6 w-6 text-warning" />
          <div>
            <p className="font-semibold text-foreground">Payment received — waiting for confirmation</p>
            <p className="text-[12.5px] text-muted-foreground">Your bank is still confirming. We keep checking automatically; nothing is lost if you leave this page.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={onCheck} leftIcon={<RefreshCw className="h-4 w-4" />}>Check now</Button>
      </div>
    );
  }
  if (phase === 'network') {
    return (
      <div className={cn(base, 'border-warning/30 bg-warning/10')} role="alert">
        <div className="flex items-center gap-3">
          <WifiOff className="h-6 w-6 text-warning" />
          <div>
            <p className="font-semibold text-foreground">Connection interrupted</p>
            <p className="text-[12.5px] text-muted-foreground">If you were charged, don't pay again — reconnect and check the status. Your payment is safe.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={onRetryVerify} leftIcon={<RefreshCw className="h-4 w-4" />}>Check status</Button>
      </div>
    );
  }
  if (phase === 'cancelled') {
    return (
      <div className={cn(base, 'border-border bg-surface/60')} role="status">
        <div className="flex items-center gap-3">
          <XCircle className="h-6 w-6 text-muted-foreground" />
          <div>
            <p className="font-semibold text-foreground">Checkout cancelled</p>
            <p className="text-[12.5px] text-muted-foreground">{message ?? 'No money was taken.'}</p>
          </div>
        </div>
        <Button size="sm" onClick={onRetry}>Try again</Button>
      </div>
    );
  }
  return (
    <div className={cn(base, 'border-destructive/30 bg-destructive/10')} role="alert">
      <div className="flex items-center gap-3">
        <AlertTriangle className="h-6 w-6 text-destructive" />
        <div>
          <p className="font-semibold text-foreground">{phase === 'unavailable' ? 'Payments unavailable' : 'Payment was not completed'}</p>
          <p className="text-[12.5px] text-muted-foreground">{message ?? 'Something went wrong. You have not been charged.'}</p>
        </div>
      </div>
      {phase !== 'unavailable' ? <Button size="sm" onClick={onRetry}>Try again</Button> : null}
    </div>
  );
}
