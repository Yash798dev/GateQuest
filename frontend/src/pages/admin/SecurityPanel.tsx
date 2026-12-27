import { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, ChevronLeft, ChevronRight, Eye, Fingerprint, Laptop, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import type { AppNotification, ReplacementRequestRow, SecurityEventRow } from '../../lib/types';
import { formatDateTime, relativeTime } from '../../lib/format';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Field, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { StatCard } from '../../components/ui/StatCard';
import { EmptyState, ErrorState, InlineNotice, PageSkeleton } from '../../components/ui/Feedback';
import { Tabs } from '../../components/ui/Tabs';
import { toast } from '../../store/toastStore';

const TYPE_LABEL: Record<string, string> = {
  DEVICE_LIMIT_EXCEEDED: 'Third-device attempt',
  ACCOUNT_SWITCH_ATTEMPT: 'Account switching on a device',
  ANOTHER_DEVICE_ACTIVE: 'Blocked: another device active',
  REVOKED_DEVICE_LOGIN: 'Revoked device login',
  INVALID_DEVICE_PROOF: 'Invalid device proof',
  TRIAL_DENIED: 'Trial denied',
  REPEATED_TRIAL_SIGNUP: 'Repeated trial sign-ups',
  DEVICE_REPLACEMENT_REQUESTED: 'Replacement requested',
  DEVICE_REPLACEMENT_APPROVED: 'Replacement approved',
  DEVICE_REPLACEMENT_REJECTED: 'Replacement rejected',
  PAYMENT_SIGNATURE_INVALID: 'Invalid payment signature',
  PAYMENT_MISMATCH: 'Payment mismatch',
  WEBHOOK_SIGNATURE_INVALID: 'Spoofed webhook'
};

const SEVERITY_TONE: Record<string, 'danger' | 'warning' | 'neutral'> = { high: 'danger', medium: 'warning', low: 'neutral' };
const REVIEW_TONE: Record<string, 'warning' | 'success' | 'neutral' | 'info'> = { OPEN: 'warning', REVIEWED: 'success', DISMISSED: 'neutral', ACTIONED: 'info' };

interface Summary {
  totalEvents: number;
  openEvents: number;
  thirdDeviceAttempts: number;
  repeatedSuspiciousRegistrations: number;
  accountSwitchingAttempts: number;
  deviceReplacementRequests: number;
  pendingReplacements: number;
  unreadNotifications: number;
  recentBlockedLogins: SecurityEventRow[];
}

type View = 'alerts' | 'replacements';

export function SecurityPanel() {
  const [view, setView] = useState<View>('alerts');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await api.get<Summary>('/admin/security/summary'));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  if (error && !summary) return <Card><ErrorState message={error} onRetry={() => void loadSummary()} /></Card>;
  if (!summary) return <PageSkeleton />;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Security events" value={String(summary.totalEvents)} hint={`${summary.openEvents} open`} icon={<ShieldAlert className="h-4 w-4" />} />
        <StatCard label="Third-device attempts" value={String(summary.thirdDeviceAttempts)} hint="last 30 days" icon={<Laptop className="h-4 w-4" />} />
        <StatCard label="Suspicious sign-ups / switching" value={String(summary.repeatedSuspiciousRegistrations + summary.accountSwitchingAttempts)} hint="last 30 days" icon={<Fingerprint className="h-4 w-4" />} />
        <StatCard label="Replacement requests" value={String(summary.pendingReplacements)} hint="awaiting review" icon={<BellRing className="h-4 w-4" />} />
      </div>

      <Tabs
        value={view}
        onChange={(v) => setView(v)}
        size="sm"
        tabs={[
          { value: 'alerts', label: 'Security alerts', count: summary.openEvents },
          { value: 'replacements', label: 'Device replacements', count: summary.pendingReplacements }
        ]}
      />

      {view === 'alerts' ? <AlertsView summary={summary} onChanged={() => void loadSummary()} /> : <ReplacementsView onChanged={() => void loadSummary()} />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------

function AlertsView({ summary, onChanged }: { summary: Summary; onChanged: () => void }) {
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [type, setType] = useState('');
  const [status, setStatus] = useState('OPEN');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [notes, setNotes] = useState<AppNotification[]>([]);
  const limit = 15;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (type) qs.set('type', type);
      if (status) qs.set('status', status);
      const [res, n] = await Promise.all([
        api.get<{ events: SecurityEventRow[]; total: number }>(`/admin/security/events?${qs}`),
        api.get<{ notifications: AppNotification[] }>('/admin/notifications')
      ]);
      setEvents(res.events);
      setTotal(res.total);
      setNotes(n.notifications.slice(0, 5));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, type, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async () => {
    await api.post('/admin/notifications/read');
    onChanged();
    void load();
  };

  return (
    <div className="space-y-4">
      {summary.unreadNotifications > 0 ? (
        <InlineNotice tone="warning" title={`${summary.unreadNotifications} unread security notification${summary.unreadNotifications === 1 ? '' : 's'}`} icon={<BellRing className="h-4 w-4" />}>
          <ul className="mt-1 space-y-0.5">
            {notes.filter((n) => !n.readAt).map((n) => (
              <li key={n.id}>{n.title} · <span className="text-muted-foreground">{relativeTime(n.createdAt)}</span></li>
            ))}
          </ul>
          <button onClick={() => void markRead()} className="mt-2 text-xs font-semibold text-brand hover:underline dark:text-primary">Mark all as read</button>
        </InlineNotice>
      ) : null}

      <Card>
        <CardHeader
          title="Alerts" icon={<BellRing className="h-4 w-4" />}
          description="Blocked logins and other security events. Repeated identical attempts are grouped into one row."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select value={type} onChange={(e) => { setPage(1); setType(e.target.value); }} aria-label="Event type" className="h-9 w-auto text-[13px]">
                <option value="">All types</option>
                {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Select value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }} aria-label="Review status" className="h-9 w-auto text-[13px]">
                <option value="">Any status</option>
                <option value="OPEN">Open</option>
                <option value="REVIEWED">Reviewed</option>
                <option value="ACTIONED">Actioned</option>
                <option value="DISMISSED">Dismissed</option>
              </Select>
              <Button variant="ghost" size="sm" onClick={() => void load()} loading={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>Refresh</Button>
            </div>
          }
        />
        <CardBody className="overflow-x-auto">
          {error ? <ErrorState message={error} onRetry={() => void load()} /> : events.length === 0 && !loading ? (
            <EmptyState title="No events match" description="Nothing needs your attention with these filters." />
          ) : (
            <table className="w-full min-w-[720px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-3 font-semibold">Event</th>
                  <th className="px-3 py-2 font-semibold">Account</th>
                  <th className="px-3 py-2 font-semibold">Attempted device</th>
                  <th className="px-3 py-2 font-semibold">Count</th>
                  <th className="px-3 py-2 font-semibold">Last seen</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <Badge tone={SEVERITY_TONE[e.severity] ?? 'neutral'}>{e.severity}</Badge>
                        <span className="font-medium text-foreground">{TYPE_LABEL[e.type] ?? e.type}</span>
                      </div>
                    </td>
                    <td className="px-3 text-muted-foreground">{e.accountEmail ?? '—'}</td>
                    <td className="px-3 text-muted-foreground">{e.attemptedDevice ? `${e.attemptedDevice.name ?? ''} (${e.attemptedDevice.type ?? ''})` : '—'}</td>
                    <td className="px-3 tabular-nums">{e.occurrenceCount}</td>
                    <td className="px-3 text-muted-foreground">{relativeTime(e.lastOccurredAt)}</td>
                    <td className="px-3"><Badge tone={REVIEW_TONE[e.reviewStatus]}>{e.reviewStatus.toLowerCase()}</Badge></td>
                    <td className="px-3 text-right"><Button variant="ghost" size="sm" onClick={() => setSelected(e.id)} leftIcon={<Eye className="h-4 w-4" />}>Review</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pager page={page} total={total} limit={limit} onPage={setPage} />
        </CardBody>
      </Card>

      {summary.recentBlockedLogins.length > 0 ? (
        <Card>
          <CardHeader title="Recent blocked logins" icon={<ShieldAlert className="h-4 w-4" />} />
          <CardBody className="space-y-1.5">
            {summary.recentBlockedLogins.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span><span className="font-medium text-foreground">{TYPE_LABEL[e.type] ?? e.type}</span> · <span className="text-muted-foreground">{e.accountEmail ?? 'unknown account'}</span></span>
                <span className="text-muted-foreground">{formatDateTime(e.lastOccurredAt)}</span>
              </div>
            ))}
          </CardBody>
        </Card>
      ) : null}

      <EventModal id={selected} onClose={() => setSelected(null)} onChanged={() => { onChanged(); void load(); }} />
    </div>
  );
}

interface EventDetail {
  event: SecurityEventRow;
  registeredDevices: Array<{ id: string; name: string; type: string; platform: string; browser: string; identifier: string | null; status: string; registeredAt: string; lastSeenAt: string | null }>;
  replacementRequests: Array<{ id: string; status: string; requestedAt: string }>;
}

function EventModal({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('REVIEWED');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    setDetail(null);
    setError(null);
    setNote('');
    api.get<EventDetail>(`/admin/security/events/${id}`).then((d) => { setDetail(d); setNote(d.event.reviewNote ?? ''); }).catch((e) => setError(getErrorMessage(e)));
  }, [id]);

  const save = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await api.patch(`/admin/security/events/${id}`, { reviewStatus: status, reviewNote: note });
      toast.success('Decision recorded', 'It is saved in the audit history.');
      onChanged();
      onClose();
    } catch (e) {
      toast.error('Could not save', getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(id)} onClose={onClose} title="Security event" size="lg" footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button onClick={() => void save()} loading={saving} disabled={!detail}>Save decision</Button></>}>
      {error ? <ErrorState message={error} /> : !detail ? <PageSkeleton /> : (
        <div className="space-y-4 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={SEVERITY_TONE[detail.event.severity] ?? 'neutral'}>{detail.event.severity}</Badge>
            <span className="font-semibold text-foreground">{TYPE_LABEL[detail.event.type] ?? detail.event.type}</span>
            <span className="text-muted-foreground">× {detail.event.occurrenceCount} · first {formatDateTime(detail.event.createdAt)} · last {formatDateTime(detail.event.lastOccurredAt)}</span>
          </div>
          <dl className="grid gap-2 sm:grid-cols-2">
            <Info label="Account" value={detail.event.accountEmail} />
            <Info label="IP (masked)" value={detail.event.ipAddress} />
            <Info label="Attempted device" value={detail.event.attemptedDevice ? `${detail.event.attemptedDevice.name} · ${detail.event.attemptedDevice.platform} · ${detail.event.attemptedDevice.browser}` : null} />
            <Info label="Device id (masked)" value={detail.event.attemptedDevice?.identifier ?? null} mono />
            <Info label="Notification" value={detail.event.notificationStatus} />
            <Info label="User agent" value={detail.event.userAgent} />
          </dl>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Account's registered devices</p>
            {detail.registeredDevices.length === 0 ? <p className="text-muted-foreground">None.</p> : (
              <ul className="space-y-1.5">
                {detail.registeredDevices.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface/50 px-3 py-2">
                    <span><span className="font-medium text-foreground">{d.name}</span> · {d.platform} · {d.browser} <span className="font-mono text-[11px] text-muted-foreground">{d.identifier}</span></span>
                    <span className="flex items-center gap-2"><Badge tone={d.status === 'ACTIVE' ? 'success' : 'neutral'}>{d.status.toLowerCase()}</Badge><span className="text-muted-foreground">last seen {d.lastSeenAt ? relativeTime(d.lastSeenAt) : '—'}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Decision"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="REVIEWED">Reviewed</option><option value="ACTIONED">Actioned</option><option value="DISMISSED">Dismissed</option><option value="OPEN">Re-open</option></Select></Field>
            <div className="sm:col-span-2"><Field label="Note (kept in the audit history)"><Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Info({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-surface/40 px-3 py-2">
      <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className={mono ? 'break-all font-mono text-foreground' : 'break-words text-foreground'}>{value || '—'}</dd>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------

const METHODS = [
  { value: 'PAYMENT_RECEIPT', label: 'Matched a payment receipt / Razorpay id' },
  { value: 'REGISTERED_PHONE_CALL', label: 'Called the registered phone number' },
  { value: 'SUPPORT_TICKET_EVIDENCE', label: 'Support ticket with supporting evidence' },
  { value: 'GOVERNMENT_ID', label: 'Government / institute ID checked' },
  { value: 'OTHER', label: 'Other (explain below)' }
];

function ReplacementsView({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<ReplacementRequestRow[]>([]);
  const [status, setStatus] = useState('PENDING');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<{ row: ReplacementRequestRow; mode: 'approve' | 'reject' } | null>(null);
  const [method, setMethod] = useState(METHODS[0].value);
  const [verification, setVerification] = useState('');
  const [decision, setDecision] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ requests: ReplacementRequestRow[] }>(`/admin/replacements${status ? `?status=${status}` : ''}`);
      setRows(res.requests);
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (row: ReplacementRequestRow, mode: 'approve' | 'reject') => {
    setActive({ row, mode });
    setVerification('');
    setDecision('');
    setConfirmed(false);
    setMethod(METHODS[0].value);
  };

  const submit = async () => {
    if (!active) return;
    setSaving(true);
    try {
      if (active.mode === 'approve') {
        await api.post(`/admin/replacements/${active.row.id}/approve`, { confirm: true, verificationMethod: method, verificationNote: verification, decisionNote: decision || undefined });
        toast.success('Device replaced', 'The old device is revoked and the owner was notified. Trial and Premium dates are unchanged.');
      } else {
        await api.post(`/admin/replacements/${active.row.id}/reject`, { decisionNote: decision });
        toast.success('Request rejected');
      }
      setActive(null);
      onChanged();
      void load();
    } catch (err) {
      toast.error('Could not complete the action', getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const canSubmit = active?.mode === 'approve' ? confirmed && verification.trim().length >= 10 : decision.trim().length >= 5;

  return (
    <Card>
      <CardHeader
        title="Device replacement requests" icon={<Laptop className="h-4 w-4" />}
        description="Verify the account owner's identity outside the app first. Approving revokes the old device, registers the new one and keeps trial and Premium dates unchanged."
        action={
          <div className="flex items-center gap-2">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="h-9 w-auto text-[13px]">
              <option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option><option value="">All</option>
            </Select>
            <Button variant="ghost" size="sm" onClick={() => void load()} loading={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>Refresh</Button>
          </div>
        }
      />
      <CardBody className="space-y-3">
        {error ? <ErrorState message={error} onRetry={() => void load()} /> : rows.length === 0 && !loading ? <EmptyState title="No requests" description="Nothing is waiting for review." /> : rows.map((r) => (
          <div key={r.id} className="rounded-xl border border-border bg-surface/40 p-4 text-[13px]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-foreground">{r.accountName} <span className="font-normal text-muted-foreground">· {r.accountEmail}</span></p>
                <p className="text-muted-foreground">Requested {formatDateTime(r.requestedAt)}{r.requestedIp ? ` · from ${r.requestedIp}` : ''}</p>
              </div>
              <Badge tone={r.status === 'PENDING' ? 'warning' : r.status === 'APPROVED' ? 'success' : 'danger'}>{r.status.toLowerCase()}</Badge>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <Info label="Replace (old device)" value={r.oldDevice ? `${r.oldDevice.name} · ${r.oldDevice.platform} (${r.oldDevice.status.toLowerCase()})` : 'No longer on record'} />
              <Info label="With (new device)" value={`${r.newDevice.name} · ${r.newDevice.platform} · ${r.newDevice.browser}`} />
              <Info label="Reason given" value={r.reason} />
              <Info label="Contact note" value={r.contactNote} />
            </div>
            {r.status !== 'PENDING' ? (
              <p className="mt-2 text-muted-foreground">Decided {formatDateTime(r.reviewedAt)}{r.verificationMethod ? ` · verified via ${r.verificationMethod.toLowerCase().replace(/_/g, ' ')}` : ''}{r.verificationNote ? ` — ${r.verificationNote}` : ''}{r.decisionNote ? ` — ${r.decisionNote}` : ''}</p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="success" leftIcon={<Check className="h-4 w-4" />} onClick={() => open(r, 'approve')}>Verify &amp; approve</Button>
                <Button size="sm" variant="outline" leftIcon={<X className="h-4 w-4" />} onClick={() => open(r, 'reject')}>Reject</Button>
              </div>
            )}
          </div>
        ))}
      </CardBody>

      <Modal
        open={Boolean(active)}
        onClose={() => setActive(null)}
        title={active?.mode === 'approve' ? 'Approve device replacement' : 'Reject request'}
        footer={<><Button variant="ghost" onClick={() => setActive(null)}>Cancel</Button><Button variant={active?.mode === 'approve' ? 'danger' : 'primary'} loading={saving} disabled={!canSubmit} onClick={() => void submit()}>{active?.mode === 'approve' ? 'Replace device' : 'Reject request'}</Button></>}
      >
        {active ? (
          <div className="space-y-3 text-[13px]">
            {active.mode === 'approve' ? (
              <>
                <InlineNotice tone="warning" title="This revokes a device">
                  {active.row.oldDevice?.name ?? 'The old device'} will be signed out immediately and cannot be used again. {active.row.newDevice.name} becomes registered for {active.row.accountEmail}.
                </InlineNotice>
                <Field label="How was the owner verified?" required>
                  <Select value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>
                </Field>
                <Field label="Verification details" required hint="At least 10 characters. Stored in the audit log.">
                  <Textarea rows={3} maxLength={500} value={verification} onChange={(e) => setVerification(e.target.value)} />
                </Field>
                <Field label="Decision note (optional)"><Textarea rows={2} maxLength={500} value={decision} onChange={(e) => setDecision(e.target.value)} /></Field>
                <label className="flex items-start gap-2 text-foreground">
                  <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                  I have verified this person's identity and understand this replaces the device.
                </label>
              </>
            ) : (
              <Field label="Reason for rejecting" required hint="Shown in the audit log."><Textarea rows={3} maxLength={500} value={decision} onChange={(e) => setDecision(e.target.value)} /></Field>
            )}
          </div>
        ) : null}
      </Modal>
    </Card>
  );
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
