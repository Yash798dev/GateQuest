import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, GraduationCap, RefreshCw, X } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import type { DepartmentRequest } from '../../lib/types';
import { formatDateTime } from '../../lib/format';
import { DEPARTMENTS } from '../../lib/departments';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Input, Select } from '../../components/ui/Input';
import { EmptyState, ErrorState } from '../../components/ui/Feedback';
import { toast } from '../../store/toastStore';

type Row = DepartmentRequest & { accountEmail: string; accountName: string };

const nameOf = (code: string) => DEPARTMENTS.find((d) => d.code === code)?.name ?? code;

/** Students asking to move to another department. Nothing changes for them until approved. */
export function DepartmentPanel({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState('PENDING');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ requests: Row[] }>(`/admin/department-requests${status ? `?status=${status}` : ''}`);
      setRows(data.requests);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the requests.'));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (row: Row, action: 'approve' | 'reject') => {
    setBusy(`${row.id}:${action}`);
    try {
      await api.post(`/admin/department-requests/${row.id}/${action}`, { note: notes[row.id] ?? '' });
      toast.success(action === 'approve' ? 'Approved' : 'Declined', row.accountEmail);
      onChanged();
      await load();
    } catch (err) {
      toast.error('Could not save the decision', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Department change requests"
        description="A student keeps the department chosen at registration unless you approve a change."
        icon={<GraduationCap className="h-4 w-4" />}
        action={
          <div className="flex items-center gap-2">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="h-9 w-auto py-1.5 text-[13px]">
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Declined</option>
              <option value="">All</option>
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
          <EmptyState title="No requests" description="Nothing is waiting for review." />
        ) : (
          rows.map((row) => (
            <div key={row.id} className="rounded-xl border border-border bg-surface/40 p-4 text-[13px]" data-testid="department-request">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    {row.accountName} <span className="font-normal text-muted-foreground">· {row.accountEmail}</span>
                  </p>
                  <p className="text-muted-foreground">Requested {formatDateTime(row.requestedAt)}</p>
                </div>
                <Badge tone={row.status === 'PENDING' ? 'warning' : row.status === 'APPROVED' ? 'success' : 'danger'}>
                  {row.status === 'REJECTED' ? 'declined' : row.status.toLowerCase()}
                </Badge>
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-2 font-medium text-foreground">
                {nameOf(row.fromDepartment)} <ArrowRight className="h-4 w-4 text-muted-foreground" aria-label="to" /> {nameOf(row.toDepartment)}
              </p>
              {row.status === 'PENDING' ? (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={notes[row.id] ?? ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [row.id]: e.target.value }))}
                    placeholder="Note to the student (optional)"
                    aria-label="Note to the student"
                    maxLength={300}
                    className="h-9 flex-1"
                  />
                  <div className="flex gap-2">
                    <Button size="sm" variant="success" loading={busy === `${row.id}:approve`} disabled={Boolean(busy)} onClick={() => void decide(row, 'approve')} leftIcon={<Check className="h-4 w-4" />}>
                      Approve
                    </Button>
                    <Button size="sm" variant="outline" loading={busy === `${row.id}:reject`} disabled={Boolean(busy)} onClick={() => void decide(row, 'reject')} leftIcon={<X className="h-4 w-4" />}>
                      Decline
                    </Button>
                  </div>
                </div>
              ) : row.reviewedAt ? (
                <p className="mt-2 text-muted-foreground">
                  Decided {formatDateTime(row.reviewedAt)}
                  {row.decisionNote ? ` — ${row.decisionNote}` : ''}
                </p>
              ) : null}
            </div>
          ))
        )}
      </CardBody>
    </Card>
  );
}
