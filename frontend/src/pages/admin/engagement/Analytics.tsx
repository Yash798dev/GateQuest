import { useState } from 'react';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { StatCard } from '../../../components/ui/StatCard';
import { Select } from '../../../components/ui/Input';
import { ErrorState, PageSkeleton } from '../../../components/ui/Feedback';
import { formatDateTime } from '../../../lib/format';
import { Pager, RangePicker, Table, Td, lastDays, useAdmin } from './shared';

interface AnalyticsData {
  campaigns: Array<{ campaignId: string; name: string; channel: string; queued: number; sent: number; delivered: number; bounced: number; failed: number; skipped: number; opened: number; clicked: number; returned: number; attempted: number; firstQuestion: number }>;
  funnel: {
    stages: Array<{ label: string; count: number; fromPrevious: number; fromStart: number }>;
    medianHoursToFirstAttempt: number | null;
    averageHoursToFirstAttempt: number | null;
    activationRate: number;
    returningRate: number;
    retention: Array<{ day: number; eligible: number; retained: number; rate: number }>;
    challengeToPracticeRate: number;
  };
}

interface Delivery {
  id: string;
  campaign: string;
  email: string;
  channel: string;
  status: string;
  error: string | null;
  createdAt: string;
  openedAt: string | null;
  clickedAt: string | null;
}

export function Analytics() {
  const [range, setRange] = useState(() => lastDays(30));
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const { data, error, load } = useAdmin<AnalyticsData>(`/analytics?from=${range.from}&to=${range.to}`);
  const log = useAdmin<{ total: number; deliveries: Delivery[] }>(`/deliveries?status=${status}&page=${page}`);

  if (error) return <Card><ErrorState message={error} onRetry={() => void load()} /></Card>;
  if (!data) return <PageSkeleton />;
  const f = data.funnel;
  const total = data.campaigns.reduce(
    (a, c) => ({ sent: a.sent + c.sent, failed: a.failed + c.failed, clicked: a.clicked + c.clicked, returned: a.returned + c.returned, attempted: a.attempted + c.attempted, firstQuestion: a.firstQuestion + c.firstQuestion }),
    { sent: 0, failed: 0, clicked: 0, returned: 0, attempted: 0, firstQuestion: 0 }
  );
  const rate = (n: number, of: number) => (of ? `${Math.round((n / of) * 1000) / 10}%` : '—');

  return (
    <div className="space-y-4">
      <RangePicker value={range} onChange={setRange} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Messages sent" value={total.sent} hint={`${total.failed} failed`} />
        <StatCard label="Clicked" value={total.clicked} hint={`${rate(total.clicked, total.sent)} click-through`} />
        <StatCard label="Attempted within 48h" value={total.attempted} hint={`${total.returned} returned`} />
        <StatCard label="First question after message" value={total.firstQuestion} hint="counted per campaign and channel" />
      </div>

      <Card className="overflow-hidden">
        <CardHeader title="Campaign performance" description="“Sent” means accepted by the provider, not seen. Opens are unreliable (privacy proxies). Returns and attempts are within 48 hours and are not proof of cause." />
        <CardBody className="px-0 pt-2">
          <Table head={['Campaign', 'Channel', 'Queued', 'Sent', 'Delivered', 'Bounced', 'Failed', 'Skipped', 'Opened', 'Clicked', 'CTR', 'Returned', 'Attempted', 'First Q']}>
            {data.campaigns.map((c) => (
              <tr key={`${c.campaignId}-${c.channel}`}>
                <Td className="whitespace-nowrap font-medium">{c.name}</Td>
                <Td>{c.channel}</Td>
                <Td>{c.queued}</Td><Td>{c.sent}</Td>
                <Td>{c.channel === 'email' ? c.delivered : '—'}</Td>
                <Td>{c.channel === 'email' ? c.bounced : '—'}</Td>
                <Td>{c.failed}</Td><Td>{c.skipped}</Td>
                <Td>{c.channel === 'email' ? c.opened : '—'}</Td>
                <Td>{c.clicked}</Td><Td>{rate(c.clicked, c.sent)}</Td><Td>{c.returned}</Td><Td>{c.attempted}</Td><Td>{c.firstQuestion}</Td>
              </tr>
            ))}
          </Table>
          {!data.campaigns.length ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing was sent in this range.</p> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Activation funnel" description="Learners who registered in this range" />
        <CardBody className="space-y-3 pt-3">
          {f.stages.map((s) => (
            <div key={s.label}>
              <div className="flex justify-between gap-3 text-sm">
                <span className="font-medium text-foreground">{s.label}</span>
                <span className="tabular-nums text-muted-foreground">{s.count} · {s.fromPrevious}% of previous · {s.fromStart}% of all</span>
              </div>
              <div className="mt-1 h-3 overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-primary" style={{ width: `${s.fromStart}%` }} />
              </div>
            </div>
          ))}
        </CardBody>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Time to first attempt" value={f.medianHoursToFirstAttempt === null ? '—' : `${f.medianHoursToFirstAttempt}h`} hint={`median · average ${f.averageHoursToFirstAttempt ?? '—'}h`} />
        <StatCard label="First-question activation" value={`${f.activationRate}%`} />
        <StatCard label="Returning users" value={`${f.returningRate}%`} hint="active on 2+ days" />
        <StatCard label="Challenge → more practice" value={`${f.challengeToPracticeRate}%`} hint="within 24 hours" />
        {f.retention.map((r) => <StatCard key={r.day} label={`Day-${r.day} retention`} value={r.eligible ? `${r.rate}%` : '—'} hint={`${r.retained} of ${r.eligible} eligible`} />)}
      </div>

      <Card className="overflow-hidden">
        <CardHeader
          title="Delivery log"
          action={
            <Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}>
              <option value="">All statuses</option>
              {['queued', 'sent', 'delivered', 'failed', 'bounced', 'complained', 'skipped'].map((s) => <option key={s}>{s}</option>)}
            </Select>
          }
        />
        <CardBody className="px-0 pt-2">
          <Table head={['When', 'Campaign', 'User', 'Channel', 'Status', 'Note']}>
            {log.data?.deliveries.map((d) => (
              <tr key={d.id}>
                <Td className="whitespace-nowrap">{formatDateTime(d.createdAt)}</Td>
                <Td>{d.campaign}</Td><Td>{d.email}</Td><Td>{d.channel}</Td>
                <Td>{d.status}{d.clickedAt ? ' · clicked' : ''}</Td>
                <Td className="text-xs text-muted-foreground">{d.error}</Td>
              </tr>
            ))}
          </Table>
          <Pager page={page} total={log.data?.total ?? 0} pageSize={25} onPage={setPage} />
        </CardBody>
      </Card>
    </div>
  );
}
