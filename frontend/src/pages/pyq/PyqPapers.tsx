import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Timer } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import type { FiltersResponse } from '../../lib/types';
import { ErrorState, Skeleton } from '../../components/ui/Feedback';
import { Card } from '../../components/ui/Card';

type Progress = Record<string, { tried: number; right: number; wrong: number }>;

export function PyqPapers() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FiltersResponse | null>(null);
  const [progress, setProgress] = useState<Progress>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [f, p] = await Promise.all([
        api.get<FiltersResponse>('/questions/filters'),
        api.get<{ years: Progress }>('/questions/paper-progress').catch(() => ({ years: {} as Progress }))
      ]);
      setFilters(f);
      setProgress(p.years);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the papers.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const papers = useMemo(() => {
    if (!filters) return [];
    return [...filters.years]
      .sort((a, b) => b - a)
      .map((year) => {
        const rows = filters.papers.filter((p) => p.year === year);
        const total = rows.reduce((sum, p) => sum + p.sessions.reduce((s, x) => s + x.questionCount, 0), 0);
        const prog = progress[String(year)] ?? { tried: 0, right: 0, wrong: 0 };
        return { year, total, ...prog, name: rows[0]?.paperName ?? '' };
      });
  }, [filters, progress]);

  if (error) {
    return (
      <Card>
        <ErrorState message={error} onRetry={() => void load()} />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Papers</p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight sm:text-4xl">
          {loading ? 'GATE papers' : `${papers.length} GATE papers, ${papers[papers.length - 1]?.year}–${papers[0]?.year}`}
        </h1>
        <p className="mt-2 max-w-2xl text-[14px] leading-6 text-muted-foreground">
          Open a paper to answer its questions one by one with official solutions, or take it as a timed mock.
        </p>
      </div>

      {/* Year chips */}
      <div className="flex flex-wrap gap-2" role="navigation" aria-label="Jump to year">
        {loading
          ? Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-10 w-16" />)
          : papers.map((p) => (
              <button
                key={p.year}
                onClick={() => navigate(`/app/pyq?year=${p.year}`)}
                className="rounded-xl border-2 border-success/50 bg-card px-3.5 py-2 text-[13px] font-bold text-foreground transition-colors hover:border-success hover:bg-success/10"
              >
                {p.year}
              </button>
            ))}
      </div>

      <div>
        <h2 className="text-lg font-bold">All papers</h2>
        <p className="text-[12px] text-muted-foreground">Newest first · your progress is tracked per paper.</p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {loading
            ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)
            : papers.map((p) => {
                const right = p.total ? (p.right / p.total) * 100 : 0;
                const wrong = p.total ? (p.wrong / p.total) * 100 : 0;
                return (
                  <div
                    key={p.year}
                    className="card group relative p-4 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-glow"
                  >
                    <Link to={`/app/pyq?year=${p.year}`} className="absolute inset-0 z-0 rounded-2xl" aria-label={`Open GATE ${p.year}`} />
                    <div className="pointer-events-none relative z-10 flex items-center gap-3">
                      <span className="font-display text-3xl font-bold tracking-tight">{p.year}</span>
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold">GATE {p.year}</p>
                        <p className="text-[12px] text-muted-foreground">
                          {p.tried} of {p.total} tried · {p.right} right
                        </p>
                      </div>
                    </div>
                    <div className="pointer-events-none relative z-10 mt-3 flex h-1.5 overflow-hidden rounded-full bg-secondary">
                      <span className="bg-success" style={{ width: `${right}%` }} />
                      <span className="bg-destructive" style={{ width: `${wrong}%` }} />
                    </div>
                    <div className="relative z-10 mt-3 flex items-center gap-2 text-[11.5px] font-semibold">
                      <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2.5 py-1 text-success">
                        <BookOpen className="h-3 w-3" /> Open paper
                      </span>
                      <Link
                        to="/app/mock-tests"
                        className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-muted-foreground transition-colors hover:text-foreground"
                      >
                        <Timer className="h-3 w-3" /> Take it as a mock
                      </Link>
                      <ArrowRight className="pointer-events-none ml-auto h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </div>
                );
              })}
        </div>
      </div>
    </div>
  );
}
