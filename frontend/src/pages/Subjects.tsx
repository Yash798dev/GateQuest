import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Layers, Search, Sparkles, Target, TrendingUp, X } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { AnalyticsResponse, Catalog, SubjectStat } from '../lib/types';
import { formatNumber, formatPercent } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { ProgressBar } from '../components/ui/Progress';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { StatCard } from '../components/ui/StatCard';
import { cn } from '../utils/cn';

interface SubjectCard {
  subjectCode: string;
  subjectName: string;
  questionCount: number;
  topics: number;
  stat: SubjectStat | null;
}

export default function Subjects() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'coverage' | 'name' | 'size' | 'accuracy'>('coverage');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catalogData, analyticsData] = await Promise.all([
        api.get<Catalog>('/catalog'),
        api.get<AnalyticsResponse>('/analytics/me').catch(() => null)
      ]);
      setCatalog(catalogData);
      setAnalytics(analyticsData);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the subject catalog.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const cards = useMemo<SubjectCard[]>(() => {
    if (!catalog) return [];
    const statByCode = new Map((analytics?.subjectStats ?? []).map((s) => [s.subjectCode, s]));
    const topicCount = new Map<string, number>();
    for (const topic of catalog.topics) {
      if (!topic.subjectCode) continue;
      topicCount.set(topic.subjectCode, (topicCount.get(topic.subjectCode) ?? 0) + 1);
    }
    const list = catalog.subjects.map((subject) => ({
      subjectCode: subject.subjectCode,
      subjectName: subject.subjectName,
      questionCount: subject.questionCount,
      topics: topicCount.get(subject.subjectCode) ?? 0,
      stat: statByCode.get(subject.subjectCode) ?? null
    }));
    const filtered = query.trim()
      ? list.filter((s) => s.subjectName.toLowerCase().includes(query.trim().toLowerCase()))
      : list;
    return filtered.sort((a, b) => {
      if (sort === 'name') return a.subjectName.localeCompare(b.subjectName);
      if (sort === 'size') return b.questionCount - a.questionCount;
      if (sort === 'accuracy') return (b.stat?.accuracy ?? -1) - (a.stat?.accuracy ?? -1);
      return (b.stat?.coverage ?? -1) - (a.stat?.coverage ?? -1);
    });
  }, [analytics, catalog, query, sort]);

  const totals = useMemo(() => {
    if (!catalog) return { subjects: 0, questions: 0, topics: 0, attempted: 0, correct: 0 };
    return {
      subjects: catalog.subjects.length,
      questions: catalog.subjects.reduce((sum, s) => sum + s.questionCount, 0),
      topics: catalog.topics.length,
      attempted: analytics?.totals.uniqueQuestionsAttempted ?? 0,
      correct: analytics?.totals.uniqueQuestionsCorrect ?? 0
    };
  }, [analytics, catalog]);

  if (loading) return <PageSkeleton />;

  if (error || !catalog) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  const coverage = totals.questions > 0 ? (totals.attempted / totals.questions) * 100 : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><Layers className="h-3.5 w-3.5" /> Syllabus map</>}
        title="Subjects"
        description="Every subject in the imported GATE CS bank, with live coverage and accuracy from your own attempts. Coverage counts the latest attempt for each question."
        actions={
          <Link to="/app/practice">
            <Button size="sm" leftIcon={<Target className="h-4 w-4" />}>Start practice</Button>
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Subjects" value={totals.subjects} hint={`${formatNumber(totals.topics)} topics mapped`} icon={<Layers className="h-5 w-5" />} tone="brand" />
        <StatCard label="Questions" value={formatNumber(totals.questions)} hint="Across all subjects" icon={<BookOpen className="h-5 w-5" />} tone="info" />
        <StatCard label="Covered" value={formatPercent(coverage, 1)} hint={`${formatNumber(totals.attempted)} unique questions`} icon={<TrendingUp className="h-5 w-5" />} tone={coverage >= 50 ? 'success' : 'warning'} />
        <StatCard label="Unique correct" value={formatNumber(totals.correct)} hint="Latest attempt per question" icon={<Target className="h-5 w-5" />} tone="success" />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search subjects…" className="pl-9 pr-9" aria-label="Search subjects" />
          {query ? (
            <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Clear search">
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { value: 'coverage' as const, label: 'Coverage' },
              { value: 'accuracy' as const, label: 'Accuracy' },
              { value: 'size' as const, label: 'Size' },
              { value: 'name' as const, label: 'A–Z' }
            ]
          ).map((option) => (
            <button
              key={option.value}
              onClick={() => setSort(option.value)}
              className={cn(
                'rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
                sort === option.value
                  ? 'border-primary/50 bg-primary/10 text-brand dark:text-primary'
                  : 'border-border bg-surface/60 text-muted-foreground hover:text-foreground'
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {cards.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Layers className="h-6 w-6" />}
            title={query ? 'No subject matches your search' : 'No subjects in the catalog'}
            description={query ? 'Try a shorter or different keyword.' : 'The question bank has not been imported yet.'}
            action={query ? <Button variant="outline" onClick={() => setQuery('')}>Clear search</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((subject) => {
            const coverageValue = subject.stat?.coverage ?? 0;
            const accuracy = subject.stat?.accuracy ?? 0;
            const hasAttempts = (subject.stat?.uniqueAttempted ?? 0) > 0;
            return (
              <Link
                key={subject.subjectCode}
                to={`/app/subjects/${encodeURIComponent(subject.subjectCode)}`}
                className="card card-hover group flex flex-col p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold text-foreground group-hover:text-brand dark:group-hover:text-primary">
                      {subject.subjectName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {formatNumber(subject.questionCount)} questions · {formatNumber(subject.topics)} topics
                    </p>
                  </div>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-brand dark:text-primary">
                    <Layers className="h-4 w-4" />
                  </span>
                </div>

                <div className="mt-3 space-y-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[10.5px] text-muted-foreground">
                      <span>Coverage</span>
                      <span className="tabular-nums">{formatPercent(coverageValue, 0)}</span>
                    </div>
                    <ProgressBar value={coverageValue} barClassName="h-1.5" tone={coverageValue >= 60 ? 'success' : coverageValue >= 25 ? 'brand' : 'info'} />
                  </div>
                  <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                    <span>{hasAttempts ? `${formatPercent(accuracy, 0)} accuracy` : 'Not started'}</span>
                    <span>{formatNumber(subject.stat?.uniqueAttempted ?? 0)} / {formatNumber(subject.questionCount)} solved</span>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
                  <div className="flex flex-wrap gap-1">
                    {subject.stat && subject.stat.needsRevision > 0 ? (
                      <Badge tone="warning">{subject.stat.needsRevision} to revise</Badge>
                    ) : hasAttempts ? (
                      <Badge tone="success">On track</Badge>
                    ) : (
                      <Badge tone="neutral">New</Badge>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-brand dark:text-primary">
                    Open <ArrowRight className="h-3 w-3" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <div className="card flex items-start gap-2.5 p-4">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand dark:text-primary" />
        <p className="text-[11.5px] leading-5 text-muted-foreground">
          Subject labels come directly from the imported source dataset. Some papers use slightly different labels for
          related areas, and this app never silently merges them — what you see here is the source taxonomy.
        </p>
      </div>
    </div>
  );
}
