import { useCallback, useEffect, useState } from 'react';
import { api, getErrorMessage } from '../../../lib/api';
import { addDaysToToday } from './dates';
import { Input, Field } from '../../../components/ui/Input';
import { Button } from '../../../components/ui/Button';

/** GET with loading, error and reload; a changed path reloads. */
export function useAdmin<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.get<T>(`/admin/engagement${path}`));
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, load, setData };
}

export interface DateRange {
  from: string;
  to: string;
}
export const lastDays = (days: number): DateRange => ({ from: addDaysToToday(-(days - 1)), to: addDaysToToday(0) });

export function RangePicker({ value, onChange }: { value: DateRange; onChange: (range: DateRange) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label="From" className="w-40">
        <Input type="date" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
      </Field>
      <Field label="To" className="w-40">
        <Input type="date" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
      </Field>
      {[7, 30, 90].map((n) => (
        <Button key={n} size="sm" variant="outline" onClick={() => onChange(lastDays(n))}>
          {n} days
        </Button>
      ))}
    </div>
  );
}

export function Table({ head, children }: { head: React.ReactNode[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-border text-2xs uppercase tracking-wider text-muted-foreground">
          <tr>{head.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-2 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}

export const Td = ({ children, className = '' }: { children?: React.ReactNode; className?: string }) => (
  <td className={`px-3 py-2 align-top ${className}`}>{children}</td>
);

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (page: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-3 text-xs text-muted-foreground">
      <span>{total === 0 ? 'No rows' : `${page * pageSize + 1}–${Math.min(total, (page + 1) * pageSize)} of ${total}`}</span>
      <span className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button size="sm" variant="outline" disabled={(page + 1) * pageSize >= total} onClick={() => onPage(page + 1)}>Next</Button>
      </span>
    </div>
  );
}
