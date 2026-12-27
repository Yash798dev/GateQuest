import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, CreditCard, Crown, RefreshCw, Search, Settings2, Timer, Users } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import type { PaymentRecord, PlanInfo } from '../../lib/types';
import { formatDate, formatDateTime, formatPrice, relativeTime } from '../../lib/format';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Field, Input, Select, Toggle } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { StatCard } from '../../components/ui/StatCard';
import { EmptyState, ErrorState, InlineNotice, PageSkeleton } from '../../components/ui/Feedback';
import { Tabs } from '../../components/ui/Tabs';
import { toast } from '../../store/toastStore';

type Sub = 'subscriptions' | 'payments' | 'plan' | 'features' | 'audit';

interface Overview {
  trialActive: number;
  premiumActive: number;
  trialExpired: number;
  trialDenied: number;
  paidPayments: number;
  revenuePaise: number;
  pendingPayments: number;
  plan: PlanInfo;
  trialDays: number;
  razorpay: { configured: boolean; mode: 'test' | 'live' | null; webhookSecretSet: boolean };
}

export function BillingPanel() {
  const [sub, setSub] = useState<Sub>('subscriptions');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await api.get<Overview>('/admin/billing/overview'));
      setError(null);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error && !overview) return <Card><ErrorState message={error} onRetry={() => void load()} /></Card>;
  if (!overview) return <PageSkeleton />;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Trial users" value={String(overview.trialActive)} hint={`${overview.trialExpired} expired`} icon={<Timer className="h-4 w-4" />} />
        <StatCard label="Active Premium" value={String(overview.premiumActive)} icon={<Crown className="h-4 w-4" />} tone="violet" />
        <StatCard label="Revenue (paid)" value={formatPrice(overview.revenuePaise)} hint={`${overview.paidPayments} payments`} icon={<CreditCard className="h-4 w-4" />} tone="success" />
        <StatCard label="Awaiting payment" value={String(overview.pendingPayments)} hint={`${overview.trialDenied} trials denied`} icon={<Users className="h-4 w-4" />} tone="warning" />
      </div>

      {!overview.razorpay.configured ? (
        <InlineNotice tone="warning" title="Razorpay is not configured">Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET on the backend. Checkout stays disabled until then.</InlineNotice>
      ) : (
        <InlineNotice tone={overview.razorpay.mode === 'live' ? 'success' : 'info'} title={`Razorpay ${overview.razorpay.mode} mode`}>
          {overview.razorpay.webhookSecretSet ? 'Webhook secret is set.' : 'Webhook secret is missing: webhooks are rejected until RAZORPAY_WEBHOOK_SECRET is set.'}
        </InlineNotice>
      )}

      <Tabs value={sub} onChange={setSub} size="sm" tabs={[
        { value: 'subscriptions', label: 'Subscriptions & trials' },
        { value: 'payments', label: 'Payments' },
        { value: 'plan', label: 'Plan & trial', icon: <Settings2 className="h-3.5 w-3.5" /> },
        { value: 'features', label: 'Feature access' },
        { value: 'audit', label: 'Audit history' }
      ]} />

      {sub === 'subscriptions' ? <Subscriptions /> : null}
      {sub === 'payments' ? <Payments /> : null}
      {sub === 'plan' ? <PlanSettings overview={overview} onSaved={() => void load()} /> : null}
      {sub === 'features' ? <Features /> : null}
      {sub === 'audit' ? <Audit /> : null}
    </div>
  );
}

function usePaged<T>(path: string, key: string, params: Record<string, string>) {
  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const limit = 15;
  const sig = JSON.stringify(params);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: String(limit), ...JSON.parse(sig) });
      const res = await api.get<Record<string, any>>(`${path}?${qs}`);
      setRows(res[key]);
      setTotal(res.total);
      setError(null);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [path, key, page, sig]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [sig]);
  return { rows, total, page, setPage, loading, error, load, limit };
}

function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between text-[12.5px] text-muted-foreground">
      <span>Page {page} of {pages} · {total} total</span>
      <div className="flex gap-1">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [text, setText] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => onChange(text.trim()), 350);
    return () => window.clearTimeout(t);
  }, [text, onChange]);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="h-9 w-56 pl-8 text-[13px]" aria-label={placeholder} />
    </div>
  );
}

interface SubRow { userId: string; email: string; fullName: string; trialStartedAt: string | null; trialEndsAt: string | null; trialDeniedReason: string | null; premiumStartedAt: string | null; premiumExpiresAt: string | null; tier: string }

function Subscriptions() {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const { rows, total, page, setPage, loading, error, load, limit } = usePaged<SubRow>('/admin/billing/subscriptions', 'subscriptions', { filter, search });
  return (
    <Card>
      <CardHeader
        title="Subscriptions & trials" icon={<Users className="h-4 w-4" />}
        description="Trial and Premium state is computed from timestamps on the server."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={search} onChange={setSearch} placeholder="Search email" />
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter" className="h-9 w-auto text-[13px]">
              <option value="all">All</option><option value="trial">In trial</option><option value="premium">Premium</option><option value="expired">Expired / free</option>
            </Select>
            <Button variant="ghost" size="sm" onClick={() => void load()} loading={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>Refresh</Button>
          </div>
        }
      />
      <CardBody className="overflow-x-auto">
        {error ? <ErrorState message={error} onRetry={() => void load()} /> : rows.length === 0 && !loading ? <EmptyState title="No subscriptions" description="Nothing matches this filter." /> : (
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead><tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground"><th className="py-2 pr-3 font-semibold">Account</th><th className="px-3 py-2 font-semibold">Plan</th><th className="px-3 py-2 font-semibold">Trial</th><th className="px-3 py-2 font-semibold">Premium until</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId} className="border-b border-border/60 last:border-0">
                  <td className="py-2.5 pr-3"><p className="font-medium text-foreground">{r.fullName}</p><p className="text-muted-foreground">{r.email}</p></td>
                  <td className="px-3"><Badge tone={r.tier === 'PREMIUM' ? 'violet' : r.tier === 'TRIAL' ? 'brand' : 'neutral'}>{r.tier.toLowerCase()}</Badge></td>
                  <td className="px-3 text-muted-foreground">{r.trialDeniedReason ? <span title={r.trialDeniedReason}>Denied · {r.trialDeniedReason.replace(/_/g, ' ').toLowerCase()}</span> : r.trialStartedAt ? `${formatDate(r.trialStartedAt)} → ${formatDate(r.trialEndsAt)}` : '—'}</td>
                  <td className="px-3 text-muted-foreground">{r.premiumExpiresAt ? formatDate(r.premiumExpiresAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager page={page} total={total} limit={limit} onPage={setPage} />
      </CardBody>
    </Card>
  );
}

function Payments() {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const { rows, total, page, setPage, loading, error, load, limit } = usePaged<PaymentRecord & { email: string }>('/admin/billing/payments', 'payments', { status, search });

  const reconcile = async (id: string) => {
    setBusy(id);
    try {
      const r = await api.post<{ status: string }>(`/admin/billing/payments/${id}/reconcile`);
      toast.success('Reconciled with Razorpay', `Result: ${r.status}`);
      void load();
    } catch (e) {
      toast.error('Reconcile failed', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const sweep = async () => {
    try {
      const r = await api.post<{ checked: number; paid: number; expired: number; errors: number }>('/admin/billing/reconcile');
      toast.success('Sweep finished', `${r.checked} checked · ${r.paid} activated · ${r.expired} expired · ${r.errors} errors`);
      void load();
    } catch (e) {
      toast.error('Sweep failed', getErrorMessage(e));
    }
  };

  return (
    <Card>
      <CardHeader
        title="Payments" icon={<CreditCard className="h-4 w-4" />}
        description="Only the server activates Premium, after re-checking the payment with Razorpay."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={search} onChange={setSearch} placeholder="Email, order or payment id" />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="h-9 w-auto text-[13px]">
              <option value="">Any status</option><option value="PAID">Paid</option><option value="CREATED">Not completed</option><option value="PENDING_VERIFICATION">Verifying</option><option value="FAILED">Failed</option><option value="REFUNDED">Refunded</option><option value="EXPIRED">Expired</option>
            </Select>
            <Button variant="outline" size="sm" onClick={() => void sweep()}>Reconcile open orders</Button>
          </div>
        }
      />
      <CardBody className="overflow-x-auto">
        {error ? <ErrorState message={error} onRetry={() => void load()} /> : rows.length === 0 && !loading ? <EmptyState title="No payments" description="No payments match." /> : (
          <table className="w-full min-w-[820px] text-left text-[13px]">
            <thead><tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground"><th className="py-2 pr-3 font-semibold">When</th><th className="px-3 py-2 font-semibold">Account</th><th className="px-3 py-2 font-semibold">Amount</th><th className="px-3 py-2 font-semibold">Status</th><th className="px-3 py-2 font-semibold">Order / payment</th><th className="px-3 py-2" /></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-b border-border/60 last:border-0">
                  <td className="py-2.5 pr-3 text-muted-foreground">{formatDateTime(p.createdAt)}</td>
                  <td className="px-3 text-foreground">{p.email}</td>
                  <td className="px-3 font-medium">{formatPrice(p.amountPaise, p.currency)}</td>
                  <td className="px-3"><Badge tone={p.status === 'PAID' ? 'success' : p.status === 'FAILED' ? 'danger' : p.status === 'REFUNDED' ? 'info' : 'warning'}>{p.status.replace('_', ' ').toLowerCase()}</Badge></td>
                  <td className="px-3 font-mono text-[11.5px] text-muted-foreground">{p.orderId}<br />{p.paymentId ?? '—'}</td>
                  <td className="px-3 text-right">{p.status !== 'PAID' && p.status !== 'REFUNDED' ? <Button size="sm" variant="ghost" loading={busy === p.id} onClick={() => void reconcile(p.id)}>Reconcile</Button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager page={page} total={total} limit={limit} onPage={setPage} />
      </CardBody>
    </Card>
  );
}

function PlanSettings({ overview, onSaved }: { overview: Overview; onSaved: () => void }) {
  const [price, setPrice] = useState(String(overview.plan.pricePaise / 100));
  const [days, setDays] = useState(String(overview.plan.durationDays));
  const [active, setActive] = useState(overview.plan.isActive);
  const [trial, setTrial] = useState(String(overview.trialDays));
  const [confirm, setConfirm] = useState<'plan' | 'trial' | null>(null);
  const [saving, setSaving] = useState(false);

  const rupees = Number(price);
  const paise = Math.round(rupees * 100);
  const planValid = Number.isFinite(rupees) && paise >= 100 && Number.isInteger(Number(days)) && Number(days) >= 1;
  const trialValid = Number.isInteger(Number(trial)) && Number(trial) >= 0 && Number(trial) <= 365;

  const save = async () => {
    setSaving(true);
    try {
      if (confirm === 'plan') await api.put('/admin/billing/plan', { pricePaise: paise, durationDays: Number(days), isActive: active, confirm: true });
      else await api.put('/admin/billing/settings', { trialDays: Number(trial), confirm: true });
      toast.success('Saved', 'Recorded in the audit history.');
      setConfirm(null);
      onSaved();
    } catch (e) {
      toast.error('Could not save', getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Premium plan" description="Price is stored in integer paise. New orders use the new price; existing orders keep theirs." icon={<Crown className="h-4 w-4" />} />
        <CardBody className="space-y-3">
          <Field label="Price (₹)" hint={`= ${Number.isFinite(paise) ? paise : '—'} paise`}><Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Field label="Validity (days)"><Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></Field>
          <div className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5"><span className="text-[13px] text-foreground">Plan available for purchase</span><Toggle checked={active} onChange={setActive} label="Plan available" /></div>
          <Button disabled={!planValid} onClick={() => setConfirm('plan')}>Review &amp; save</Button>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Free trial" description="Applies to trials granted from now on. Trials already started are never changed." icon={<Timer className="h-4 w-4" />} />
        <CardBody className="space-y-3">
          <Field label="Trial length (days)" hint="0 turns the trial off."><Input inputMode="numeric" value={trial} onChange={(e) => setTrial(e.target.value)} /></Field>
          <Button disabled={!trialValid} onClick={() => setConfirm('trial')}>Review &amp; save</Button>
        </CardBody>
      </Card>

      <Modal open={confirm !== null} onClose={() => setConfirm(null)} title="Confirm change" footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button><Button loading={saving} onClick={() => void save()}>Confirm</Button></>}>
        {confirm === 'plan' ? (
          <p className="text-[13.5px] leading-6 text-foreground">Set Premium to <strong>{formatPrice(paise)}</strong> for <strong>{days} days</strong>{active ? '' : ' and make it unavailable'}? Students will see the new price immediately.</p>
        ) : (
          <p className="text-[13.5px] leading-6 text-foreground">Set the free trial to <strong>{trial} days</strong> for new trials?</p>
        )}
      </Modal>
    </div>
  );
}

interface FeatureRow { key: string; displayName: string; description: string; accessType: 'FREE' | 'PREMIUM'; trialEnabled: boolean; premiumEnabled: boolean; isEnabled: boolean }

function Features() {
  const [rows, setRows] = useState<FeatureRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ row: FeatureRow; patch: Partial<FeatureRow>; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows((await api.get<{ features: FeatureRow[] }>('/admin/billing/features')).features);
      setError(null);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!pending) return;
    setSaving(true);
    try {
      await api.put(`/admin/billing/features/${encodeURIComponent(pending.row.key)}`, { ...pending.patch, confirm: true });
      toast.success('Feature updated', 'Takes effect within about 30 seconds.');
      setPending(null);
      void load();
    } catch (e) {
      toast.error('Could not update', getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (error && !rows) return <Card><ErrorState message={error} onRetry={() => void load()} /></Card>;
  if (!rows) return <PageSkeleton />;

  return (
    <Card>
      <CardHeader title="Feature access" icon={<Settings2 className="h-4 w-4" />} description="Decides which features are free, premium, open during the trial, or switched off. Enforced by the backend." />
      <CardBody className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-[13px]">
          <thead><tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground"><th className="py-2 pr-3 font-semibold">Feature</th><th className="px-3 py-2 font-semibold">Access</th><th className="px-3 py-2 text-center font-semibold">In trial</th><th className="px-3 py-2 text-center font-semibold">Premium</th><th className="px-3 py-2 text-center font-semibold">Enabled</th></tr></thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.key} className="border-b border-border/60 last:border-0">
                <td className="py-2.5 pr-3"><p className="font-medium text-foreground">{f.displayName}</p><p className="font-mono text-[11px] text-muted-foreground">{f.key}</p></td>
                <td className="px-3">
                  <Select value={f.accessType} aria-label={`${f.displayName} access`} className="h-8 w-auto text-[12.5px]" onChange={(e) => setPending({ row: f, patch: { accessType: e.target.value as 'FREE' | 'PREMIUM' }, text: `Make "${f.displayName}" ${e.target.value === 'FREE' ? 'FREE for everyone' : 'a PREMIUM feature'}?` })}>
                    <option value="FREE">Free</option><option value="PREMIUM">Premium</option>
                  </Select>
                </td>
                <td className="px-3 text-center"><Toggle checked={f.trialEnabled} label={`${f.displayName} in trial`} onChange={(v) => setPending({ row: f, patch: { trialEnabled: v }, text: `${v ? 'Allow' : 'Block'} "${f.displayName}" during the free trial?` })} /></td>
                <td className="px-3 text-center"><Toggle checked={f.premiumEnabled} label={`${f.displayName} for premium`} onChange={(v) => setPending({ row: f, patch: { premiumEnabled: v }, text: `${v ? 'Allow' : 'Block'} "${f.displayName}" for paying users?` })} /></td>
                <td className="px-3 text-center"><Toggle checked={f.isEnabled} label={`${f.displayName} enabled`} onChange={(v) => setPending({ row: f, patch: { isEnabled: v }, text: `${v ? 'Enable' : 'DISABLE for everyone, including admins,'} "${f.displayName}"?` })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
      <Modal open={Boolean(pending)} onClose={() => setPending(null)} title="Confirm feature change" footer={<><Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button><Button loading={saving} onClick={() => void save()}>Confirm</Button></>}>
        <p className="text-[13.5px] leading-6 text-foreground">{pending?.text}</p>
      </Modal>
    </Card>
  );
}

interface AuditRow { id: string; action: string; resourceType: string; resourceId: string | null; actorUserId: string | null; targetUserId: string | null; actorEmail: string | null; targetEmail: string | null; metadata: Record<string, unknown> | null; createdAt: string }

function Audit() {
  const [action, setAction] = useState('');
  const { rows, total, page, setPage, loading, error, load, limit } = usePaged<AuditRow>('/admin/audit', 'logs', { action });
  return (
    <Card>
      <CardHeader
        title="Audit history" icon={<Search className="h-4 w-4" />}
        description="Every sensitive administrative and payment action."
        action={<div className="flex items-center gap-2"><Select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Action" className="h-9 w-auto text-[13px]">
          <option value="">All actions</option><option value="PAYMENT_ACTIVATED_PREMIUM">Premium activated</option><option value="DEVICE_REPLACEMENT_APPROVED">Replacement approved</option><option value="DEVICE_REPLACEMENT_REJECTED">Replacement rejected</option><option value="PLAN_UPDATED">Plan updated</option><option value="TRIAL_DAYS_UPDATED">Trial length updated</option><option value="FEATURE_CONFIG_UPDATED">Feature config</option><option value="SECURITY_EVENT_REVIEWED">Event reviewed</option><option value="ADMIN_USER_UPDATED">User changed</option>
        </Select><Button variant="ghost" size="sm" onClick={() => void load()} loading={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>Refresh</Button></div>}
      />
      <CardBody className="overflow-x-auto">
        {error ? <ErrorState message={error} onRetry={() => void load()} /> : rows.length === 0 && !loading ? <EmptyState title="Nothing recorded yet" description="Audit entries appear here." /> : (
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead><tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground"><th className="py-2 pr-3 font-semibold">When</th><th className="px-3 py-2 font-semibold">Action</th><th className="px-3 py-2 font-semibold">Actor</th><th className="px-3 py-2 font-semibold">Target</th><th className="px-3 py-2 font-semibold">Details</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 align-top last:border-0">
                  <td className="py-2.5 pr-3 text-muted-foreground">{relativeTime(r.createdAt)}<br /><span className="text-[11px]">{formatDateTime(r.createdAt)}</span></td>
                  <td className="px-3 font-medium text-foreground">{r.action.replace(/_/g, ' ').toLowerCase()}</td>
                  <td className="px-3 text-muted-foreground">{r.actorEmail ?? (r.actorUserId ? 'user' : 'system')}</td>
                  <td className="px-3 text-muted-foreground">{r.targetEmail ?? '—'}</td>
                  <td className="max-w-[260px] px-3 font-mono text-[11px] text-muted-foreground"><span className="line-clamp-3 break-all">{r.metadata ? JSON.stringify(r.metadata) : '—'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager page={page} total={total} limit={limit} onPage={setPage} />
      </CardBody>
    </Card>
  );
}
