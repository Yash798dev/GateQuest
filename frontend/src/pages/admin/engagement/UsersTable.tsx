import { useEffect, useState } from 'react';
import { Download, Send } from 'lucide-react';
import { api, getErrorMessage } from '../../../lib/api';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Field, Input, Select } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { ErrorState, Skeleton } from '../../../components/ui/Feedback';
import { formatDate, formatDateTime } from '../../../lib/format';
import { toast } from '../../../store/toastStore';
import { Pager, Table, Td, useAdmin } from './shared';

interface Row {
  id: string;
  name: string;
  email: string;
  department: string;
  registeredAt: string;
  lastLoginAt: string | null;
  lastActivityAt: string | null;
  totalAttempts: number;
  lastAttemptAt: string | null;
  inactiveDays: number;
  pushPermission: string;
  pushSubscribed: boolean;
  emailSubscribed: boolean;
  segmentLabel: string;
}

interface Detail extends Row {
  loginSessions: number;
  correctAttempts: number;
  challenge: { currentStreak: number; longestStreak: number; completed: number; accuracy: number };
  exitPopup: { shown: number; clicked: number };
  devices: Array<{ userAgent: string | null; lastSeenAt: string; revokedAt: string | null; revokedReason: string | null }>;
  deliveries: Array<{ id: string; campaign: string; channel: string; status: string; createdAt: string; clickedAt: string | null; error: string | null }>;
}

const FILTERS = {
  audience: { label: 'Activity', options: [['', 'Everyone'], ['never', 'Never attempted'], ['inactive_3', 'Inactive 3+ days'], ['inactive_7', 'Inactive 7+ days'], ['new', 'New, no question yet'], ['active', 'Active'], ['engaged', 'Engaged']] },
  registered: { label: 'Registered', options: [['', 'Any time'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month']] },
  push: { label: 'Notifications', options: [['', 'Any'], ['enabled', 'Enabled'], ['disabled', 'Disabled']] },
  email: { label: 'Email', options: [['', 'Any'], ['subscribed', 'Subscribed'], ['unsubscribed', 'Unsubscribed']] }
} as const;

const SORTS = [['registered', 'Registration'], ['lastLogin', 'Last login'], ['lastActivity', 'Last activity'], ['attempts', 'Attempts'], ['lastAttempt', 'Last attempt'], ['name', 'Name']];

export function UsersTable({ selected, onSelect, onMessage }: { selected: string[]; onSelect: (ids: string[]) => void; onMessage: () => void }) {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('registered');
  const [dir, setDir] = useState('desc');
  const [page, setPage] = useState(0);
  const [applied, setApplied] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setApplied(search.trim());
      setPage(0);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const query = new URLSearchParams(Object.entries({ ...filters, search: applied }).filter(([, v]) => v)).toString();
  const { data, error, load } = useAdmin<{ total: number; pageSize: number; users: Row[] }>(`/users?${query}&sort=${sort}&dir=${dir}&page=${page}`);

  const exportCsv = async () => {
    try {
      const csv = await api.get<string>(`/admin/engagement/users.csv?${query}`);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'gatequest-users.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error('Export failed', getErrorMessage(err));
    }
  };

  const open = async (id: string) => {
    try {
      setDetail(await api.get<Detail>(`/admin/engagement/users/${id}`));
    } catch (err) {
      toast.error('Could not load the user', getErrorMessage(err));
    }
  };

  const pageIds = data?.users.map((u) => u.id) ?? [];
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));

  return (
    <Card className="overflow-hidden">
      <div className="space-y-3 border-b border-border p-3">
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Search"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" /></Field>
          {Object.entries(FILTERS).map(([key, f]) => (
            <Field key={key} label={f.label}>
              <Select value={filters[key] ?? ''} onChange={(e) => { setFilters({ ...filters, [key]: e.target.value }); setPage(0); }}>
                {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </Field>
          ))}
          <Field label="Sort by">
            <Select value={`${sort}:${dir}`} onChange={(e) => { const [s, d] = e.target.value.split(':'); setSort(s); setDir(d); setPage(0); }}>
              {SORTS.flatMap(([value, label]) => [
                <option key={`${value}:desc`} value={`${value}:desc`}>{label} ↓</option>,
                <option key={`${value}:asc`} value={`${value}:asc`}>{label} ↑</option>
              ])}
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" leftIcon={<Download className="h-3.5 w-3.5" />} onClick={() => void exportCsv()}>Export CSV</Button>
          <Button size="sm" disabled={!selected.length} leftIcon={<Send className="h-3.5 w-3.5" />} onClick={onMessage}>
            Message {selected.length || ''} selected
          </Button>
          {selected.length ? <Button size="sm" variant="ghost" onClick={() => onSelect([])}>Clear selection</Button> : null}
        </div>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !data ? (
        <div className="p-4"><Skeleton className="h-40 w-full" /></div>
      ) : (
        <>
          <Table
            head={[
              <input key="all" type="checkbox" aria-label="Select this page" checked={allOnPage} onChange={() => onSelect(allOnPage ? selected.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...selected, ...pageIds])))} />,
              'User', 'Registered', 'Last login', 'Last activity', 'Questions', 'Last attempt', 'Inactive', 'Push', 'Email', 'Segment'
            ]}
          >
            {data.users.map((u) => (
              <tr key={u.id} className="hover:bg-surface/50">
                <Td><input type="checkbox" aria-label={`Select ${u.email}`} checked={selected.includes(u.id)} onChange={(e) => onSelect(e.target.checked ? [...selected, u.id] : selected.filter((id) => id !== u.id))} /></Td>
                <Td>
                  <button className="text-left" onClick={() => void open(u.id)}>
                    <span className="block font-semibold text-brand hover:underline dark:text-primary">{u.name}</span>
                    <span className="block text-xs text-muted-foreground">{u.email}</span>
                  </button>
                </Td>
                <Td className="whitespace-nowrap">{formatDate(u.registeredAt)}</Td>
                <Td className="whitespace-nowrap">{formatDate(u.lastLoginAt)}</Td>
                <Td className="whitespace-nowrap">{formatDate(u.lastActivityAt)}</Td>
                <Td>{u.totalAttempts}</Td>
                <Td className="whitespace-nowrap">{formatDate(u.lastAttemptAt)}</Td>
                <Td>{u.inactiveDays}d</Td>
                <Td><Badge tone={u.pushSubscribed ? 'success' : u.pushPermission === 'denied' ? 'danger' : 'neutral'}>{u.pushSubscribed ? 'On' : u.pushPermission === 'denied' ? 'Blocked' : 'Off'}</Badge></Td>
                <Td><Badge tone={u.emailSubscribed ? 'success' : 'warning'}>{u.emailSubscribed ? 'Yes' : 'No'}</Badge></Td>
                <Td className="whitespace-nowrap">{u.segmentLabel}</Td>
              </tr>
            ))}
          </Table>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.name} description={detail?.email} size="lg">
        {detail ? (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
              {[
                ['Segment', detail.segmentLabel], ['Department', detail.department], ['Sign-ins', detail.loginSessions],
                ['Questions', detail.totalAttempts], ['Correct', detail.correctAttempts], ['Incorrect', detail.totalAttempts - detail.correctAttempts],
                ['Challenges done', detail.challenge.completed], ['Challenge streak', detail.challenge.currentStreak], ['Challenge accuracy', `${detail.challenge.accuracy}%`],
                ['Browser permission', detail.pushPermission], ['Exit popup shown', detail.exitPopup.shown], ['Exit popup clicked', detail.exitPopup.clicked]
              ].map(([k, v]) => (
                <div key={String(k)}><dt className="text-2xs uppercase text-muted-foreground">{k}</dt><dd className="font-semibold text-foreground">{v}</dd></div>
              ))}
            </dl>
            <div>
              <h4 className="font-semibold text-foreground">Browsers</h4>
              {detail.devices.length ? detail.devices.map((d, i) => (
                <p key={i} className="truncate text-xs text-muted-foreground">{d.revokedAt ? `Removed (${d.revokedReason})` : `Active, seen ${formatDateTime(d.lastSeenAt)}`} · {d.userAgent}</p>
              )) : <p className="text-xs text-muted-foreground">No browser has subscribed.</p>}
            </div>
            <div>
              <h4 className="font-semibold text-foreground">Recent messages</h4>
              {detail.deliveries.length ? detail.deliveries.map((d) => (
                <p key={d.id} className="text-xs text-muted-foreground">{formatDateTime(d.createdAt)} · {d.campaign} · {d.channel} · {d.status}{d.clickedAt ? ' · clicked' : ''}{d.error ? ` (${d.error})` : ''}</p>
              )) : <p className="text-xs text-muted-foreground">Nothing sent yet.</p>}
            </div>
          </div>
        ) : null}
      </Modal>
    </Card>
  );
}
