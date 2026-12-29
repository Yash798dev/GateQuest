import { useEffect, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { ErrorState, PageSkeleton } from '../../../components/ui/Feedback';
import { formatDateTime } from '../../../lib/format';
import { Pager, useAdmin } from './shared';

const CHANNEL: Record<string, string> = { push: 'Push', email: 'Email', inapp: 'In-app' };

interface Eligible {
  total: number;
  push: number;
  email: number;
  inapp: number;
  matching: number;
  users: Array<{ id: string; name: string; email: string; channels: Record<string, string | null> }>;
}

interface History {
  total: number;
  deliveries: Array<{ id: string; name: string; email: string; channel: string; status: string; error: string | null; createdAt: string; sentAt: string | null }>;
}

const Person = ({ name, email }: { name: string; email: string }) => (
  <div className="min-w-0">
    <p className="truncate text-sm font-medium text-foreground">{name}</p>
    <p className="truncate text-xs text-muted-foreground">{email}</p>
  </div>
);

function EligibleList({ campaignId, forSend }: { campaignId: string; forSend?: boolean }) {
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(typed); setPage(0); }, 300);
    return () => window.clearTimeout(timer);
  }, [typed]);
  const { data, error, load } = useAdmin<Eligible>(`/campaigns/${campaignId}/recipients?page=${page}&search=${encodeURIComponent(search)}${forSend ? '&mode=send' : ''}`);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <PageSkeleton />;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {data.total} users match today · will get: {data.push} push, {data.email} email, {data.inapp} in-app
      </p>
      <Input placeholder="Search name or email" aria-label="Search recipients" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <ul className="divide-y divide-border rounded-xl border border-border">
        {data.users.map((u) => (
          <li key={u.id} className="space-y-1 px-3 py-2">
            <Person name={u.name} email={u.email} />
            <div className="flex flex-wrap gap-1">
              {Object.entries(u.channels).map(([channel, reason]) => (
                <Badge key={channel} tone={reason ? 'neutral' : 'success'}>{CHANNEL[channel] ?? channel}: {reason ?? 'will receive'}</Badge>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <Pager page={page} total={data.matching} pageSize={25} onPage={setPage} />
    </div>
  );
}

function SentList({ campaignId }: { campaignId: string }) {
  const [page, setPage] = useState(0);
  const { data, error, load } = useAdmin<History>(`/deliveries?campaignId=${campaignId}&page=${page}`);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <PageSkeleton />;
  if (!data.total) return <p className="text-sm text-muted-foreground">Nothing has been sent yet.</p>;
  return (
    <div>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {data.deliveries.map((d) => (
          <li key={d.id} className="flex items-start justify-between gap-3 px-3 py-2">
            <div className="min-w-0">
              <Person name={d.name} email={d.email} />
              {d.error ? <p className="break-words text-xs text-muted-foreground">{d.error}</p> : null}
            </div>
            <div className="shrink-0 text-right">
              <Badge tone={['sent', 'delivered'].includes(d.status) ? 'success' : ['failed', 'bounced', 'complained'].includes(d.status) ? 'danger' : 'neutral'}>
                {CHANNEL[d.channel] ?? d.channel}: {d.status}
              </Badge>
              <p className="mt-1 text-2xs text-muted-foreground">{formatDateTime(d.sentAt ?? d.createdAt)}</p>
            </div>
          </li>
        ))}
      </ul>
      <Pager page={page} total={data.total} pageSize={25} onPage={setPage} />
    </div>
  );
}

/** Who a campaign would reach today, and (with `history`) who it has already gone to. */
export function Recipients({ campaignId, history, sentOnly, forSend }: { campaignId: string; history?: boolean; sentOnly?: boolean; forSend?: boolean }) {
  const [view, setView] = useState<'eligible' | 'sent'>(sentOnly ? 'sent' : 'eligible');
  return (
    <div className="space-y-3">
      {history && !sentOnly ? (
        <div className="flex gap-2">
          <Button size="sm" variant={view === 'eligible' ? 'subtle' : 'outline'} onClick={() => setView('eligible')}>Eligible now</Button>
          <Button size="sm" variant={view === 'sent' ? 'subtle' : 'outline'} onClick={() => setView('sent')}>Already sent</Button>
        </div>
      ) : null}
      {view === 'eligible' ? <EligibleList campaignId={campaignId} forSend={forSend} /> : <SentList campaignId={campaignId} />}
    </div>
  );
}
