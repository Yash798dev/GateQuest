import { useCallback, useEffect, useState } from 'react';
import { Check, MessageSquareHeart, RefreshCw, RotateCcw, Star } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Select } from '../../components/ui/Input';
import { EmptyState, ErrorState } from '../../components/ui/Feedback';
import { toast } from '../../store/toastStore';

interface Row {
  id: string;
  kind: string;
  rating: number | null;
  message: string;
  createdAt: string;
  resolvedAt: string | null;
  accountEmail: string;
  accountName: string;
  department: string | null;
}

/** Everything users have sent from the Feedback page, newest first. */
export function FeedbackPanel({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState('new');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ feedback: Row[]; total: number; pageSize: number }>(`/admin/feedback?status=${status}&page=${page}`);
      // resolving the last message of a later page leaves it empty: step back
      if (data.feedback.length === 0 && page > 0) setPage(page - 1);
      setRows(data.feedback);
      setTotal(data.total);
      setPageSize(data.pageSize);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the feedback.'));
    } finally {
      setLoading(false);
    }
  }, [status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const setResolved = async (row: Row, resolved: boolean) => {
    setBusy(row.id);
    try {
      await api.patch(`/admin/feedback/${row.id}`, { resolved });
      onChanged();
      await load();
    } catch (err) {
      toast.error('Could not update the message', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title="User feedback"
        description="Messages sent from the Feedback page. Mark one resolved once you have dealt with it."
        icon={<MessageSquareHeart className="h-4 w-4" />}
        action={
          <div className="flex items-center gap-2">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(0);
              }}
              aria-label="Status"
              className="h-9 w-auto py-1.5 text-sm"
            >
              <option value="new">New</option>
              <option value="resolved">Resolved</option>
              <option value="all">All</option>
            </Select>
            <Button variant="ghost" size="sm" onClick={() => void load()} loading={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
          </div>
        }
      />
      <CardBody className="space-y-3">
        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : rows.length === 0 && !loading ? (
          <EmptyState title="No feedback here" description="New messages from users will show up in this list." />
        ) : (
          rows.map((row) => (
            <div key={row.id} className="rounded-xl border border-border bg-surface/40 p-4 text-sm" data-testid="feedback-row">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={row.kind === 'Problem' ? 'warning' : 'info'}>{row.kind}</Badge>
                {row.rating ? (
                  <span className="inline-flex items-center gap-1 text-2xs font-semibold text-foreground">
                    <Star className="h-3.5 w-3.5 fill-primary text-primary" /> {row.rating}/5
                  </span>
                ) : null}
                {row.resolvedAt ? <Badge tone="success">Resolved</Badge> : null}
                <span className="text-2xs text-muted-foreground">{formatDateTime(row.createdAt)}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words leading-6 text-foreground">{row.message}</p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 break-words text-2xs text-muted-foreground">
                  {row.accountName} · {row.accountEmail}
                  {row.department ? ` · ${row.department}` : ''}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  loading={busy === row.id}
                  onClick={() => void setResolved(row, !row.resolvedAt)}
                  leftIcon={row.resolvedAt ? <RotateCcw className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                >
                  {row.resolvedAt ? 'Reopen' : 'Mark resolved'}
                </Button>
              </div>
            </div>
          ))
        )}
        {total > pageSize ? (
          <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
            <Button variant="ghost" size="sm" disabled={page === 0 || loading} onClick={() => setPage(page - 1)}>
              Newer
            </Button>
            <span>
              Page {page + 1} of {Math.ceil(total / pageSize)}
            </span>
            <Button variant="ghost" size="sm" disabled={(page + 1) * pageSize >= total || loading} onClick={() => setPage(page + 1)}>
              Older
            </Button>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
