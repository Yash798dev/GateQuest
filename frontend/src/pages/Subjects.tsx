import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { subjectIcon } from '../lib/subjectIcon';
import type { Catalog } from '../lib/types';
import { Card } from '../components/ui/Card';
import { ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { Input } from '../components/ui/Input';

interface Progress {
  subjects: Record<string, { tried: number; right: number; wrong: number }>;
  types: Record<string, { tried: number; right: number }>;
}

export default function Subjects() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [progress, setProgress] = useState<Progress>({ subjects: {}, types: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, p] = await Promise.all([
        api.get<Catalog>('/catalog'),
        api.get<Progress>('/questions/subject-progress').catch(() => ({ subjects: {}, types: {} }))
      ]);
      setCatalog(c);
      setProgress(p);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the subjects.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalog?.subjects ?? [])
      .filter((s) => !q || s.subjectName.toLowerCase().includes(q))
      .map((s) => ({ ...s, ...(progress.subjects[s.subjectCode] ?? { tried: 0, right: 0, wrong: 0 }) }));
  }, [catalog, progress, query]);

  if (loading) return <PageSkeleton />;
  if (error || !catalog) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  const totalQ = catalog.subjects.reduce((s, x) => s + x.questionCount, 0);
  const typeChips = (['MCQ', 'MSQ', 'NAT'] as const)
    .map((t) => ({ t, ...(progress.types[t] ?? { tried: 0, right: 0 }) }))
    .filter((x) => x.tried > 0);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Learn by subject</p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight sm:text-4xl">By topic</h1>
        <p className="mt-2 text-[14px] text-muted-foreground">
          {catalog.subjects.length} subjects · {totalQ.toLocaleString()} questions. Open a subject to see its topics and every previous-year question in it.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-4 text-[13px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm bg-success" /> Right</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm" style={WRONG_STYLE} /> Wrong</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm bg-secondary ring-1 ring-border" /> Not tried</span>
          </div>
          <div className="relative sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search subjects…" className="h-9 pl-9" aria-label="Search subjects" />
          </div>
        </div>

        <ul className="stagger space-y-3.5">
          {rows.map((s) => (
            <li key={s.subjectCode} className="grid grid-cols-1 items-center gap-x-5 gap-y-1.5 md:grid-cols-[280px_minmax(0,1fr)_110px]">
              <SubjectLink code={s.subjectCode} name={s.subjectName} />
              <div className="flex h-4 overflow-hidden rounded-md bg-secondary/70">
                <span className="bg-success" style={{ width: `${s.questionCount ? (s.right / s.questionCount) * 100 : 0}%` }} />
                <span style={{ ...WRONG_STYLE, width: `${s.questionCount ? (s.wrong / s.questionCount) * 100 : 0}%` }} />
              </div>
              <span className="text-[13px] tabular-nums text-muted-foreground md:text-right">
                {s.tried} of {s.questionCount}
              </span>
            </li>
          ))}
        </ul>

        {typeChips.length > 0 ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {typeChips.map((x) => (
              <span key={x.t} className="rounded-xl border border-border bg-secondary/50 px-3 py-1.5 text-[12.5px] font-semibold text-foreground">
                {x.t}: {Math.round((x.right / x.tried) * 100)}% right of {x.tried}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function SubjectLink({ code, name }: { code: string; name: string }) {
  const Icon = subjectIcon(name);
  return (
    <Link
      to={`/app/subjects/${encodeURIComponent(code)}`}
      className="group flex items-center gap-3 text-[15px] font-semibold leading-snug text-foreground hover:text-brand dark:hover:text-primary"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-brand transition-all group-hover:-rotate-6 group-hover:bg-primary group-hover:text-primary-foreground dark:text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">{name}</span>
      <ArrowRight className="h-4 w-4 shrink-0 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
    </Link>
  );
}

const WRONG_STYLE: React.CSSProperties = {
  backgroundColor: 'hsl(var(--destructive) / 0.75)',
  backgroundImage: 'repeating-linear-gradient(135deg, transparent 0 3px, rgba(255,255,255,.4) 3px 5px)'
};
