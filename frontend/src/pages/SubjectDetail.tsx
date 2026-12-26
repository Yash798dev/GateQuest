import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Layers,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  X
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { AnalyticsResponse, Catalog, CatalogSubject, TopicStat } from '../lib/types';
import { formatNumber, formatPercent } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { StatCard } from '../components/ui/StatCard';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { ProgressBar } from '../components/ui/Progress';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { cn } from '../utils/cn';

interface TopicRow {
  topicCode: string;
  topicName: string;
  questionCount: number;
  stat: TopicStat | null;
}

const STATUS_TONE = {
  strong: 'success',
  steady: 'info',
  weak: 'warning'
} as const;

export default function SubjectDetail() {
  const { subjectCode = '' } = useParams<{ subjectCode: string }>();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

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
      setError(getErrorMessage(err, 'Could not load this subject.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const subject: CatalogSubject | undefined = useMemo(
    () => catalog?.subjects.find((s) => s.subjectCode === subjectCode),
    [catalog, subjectCode]
  );

  const subjectStat = useMemo(
    () => analytics?.subjectStats.find((s) => s.subjectCode === subjectCode) ?? null,
    [analytics, subjectCode]
  );

  const topics = useMemo<TopicRow[]>(() => {
    if (!catalog) return [];
    const statByCode = new Map((analytics?.topicStats ?? []).filter((t) => t.subjectCode === subjectCode).map((t) => [t.topicCode, t]));
    return catalog.topics
      .filter((topic) => topic.subjectCode === subjectCode)
      .map((topic) => ({
        topicCode: topic.topicCode,
        topicName: topic.topicName,
        questionCount: topic.questionCount,
        stat: statByCode.get(topic.topicCode) ?? null
      }))
      .sort((a, b) => {
        const aCov = a.stat?.coverage ?? 0;
        const bCov = b.stat?.coverage ?? 0;
        if (aCov !== bCov) return aCov - bCov;
        return a.topicName.localeCompare(b.topicName);
      });
  }, [analytics, catalog, subjectCode]);

  const filteredTopics = useMemo(() => {
    if (!query.trim()) return topics;
    return topics.filter((t) => t.topicName.toLowerCase().includes(query.trim().toLowerCase()));
  }, [query, topics]);

  if (loading) return <PageSkeleton />;

  if (error || !catalog) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  if (!subject) {
    return (
      <Card>
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="Subject not found"
          description="This subject code does not exist in the imported catalog. It may have been renamed in a later import."
          action={<Link to="/app/subjects"><Button variant="outline">Back to subjects</Button></Link>}
        />
      </Card>
    );
  }

  const coverage = subjectStat?.coverage ?? 0;
  const accuracy = subjectStat?.accuracy ?? 0;
  const untouched = topics.filter((t) => (t.stat?.uniqueAttempted ?? 0) === 0).length;
  const strong = topics.filter((t) => t.stat?.status === 'strong').length;
  const weak = topics.filter((t) => t.stat?.status === 'weak').length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><Layers className="h-3.5 w-3.5" /> Subject detail</>}
        title={subject.subjectName}
        description={`${formatNumber(subject.questionCount)} questions across ${formatNumber(topics.length)} topics.`}
        actions={
          <>
            <Link to="/app/subjects">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>Subjects</Button>
            </Link>
            <Link to={`/app/practice?mode=subject&subject=${encodeURIComponent(subject.subjectCode)}`}>
              <Button size="sm" leftIcon={<Play className="h-4 w-4" />}>Practice subject</Button>
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Coverage"
          value={formatPercent(coverage, 1)}
          hint={`${formatNumber(subjectStat?.uniqueAttempted ?? 0)} of ${formatNumber(subject.questionCount)} solved`}
          icon={<TrendingUp className="h-5 w-5" />}
          tone={coverage >= 50 ? 'success' : coverage >= 20 ? 'brand' : 'warning'}
        />
        <StatCard
          label="Accuracy"
          value={subjectStat && subjectStat.attempts > 0 ? formatPercent(accuracy, 1) : '—'}
          hint={`${formatNumber(subjectStat?.attempts ?? 0)} attempts recorded`}
          icon={<Target className="h-5 w-5" />}
          tone={accuracy >= 70 ? 'success' : accuracy >= 45 ? 'warning' : 'danger'}
        />
        <StatCard label="Strong topics" value={strong} hint={`${weak} need work`} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" />
        <StatCard label="Untouched topics" value={untouched} hint={`${formatNumber(topics.length)} topics total`} icon={<BookOpen className="h-5 w-5" />} tone="info" />
      </div>

      <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" aria-label="Suggested study order">
        {[
          { n: 1, title: 'Learn', body: 'Open a topic below and read questions with explanations.', to: null as string | null },
          { n: 2, title: 'Practice', body: 'Drill the whole subject with instant feedback.', to: `/app/practice?mode=subject&subject=${encodeURIComponent(subject.subjectCode)}` },
          { n: 3, title: 'Test', body: 'Check yourself under exam conditions.', to: '/app/mock-tests' }
        ].map((step) => {
          const inner = (
            <>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/25 text-xs font-bold text-foreground">{step.n}</span>
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-foreground">{step.title}</span>
                <span className="block text-[11.5px] leading-5 text-muted-foreground">{step.body}</span>
              </span>
            </>
          );
          const cls = 'card flex items-start gap-3 p-3.5';
          return (
            <li key={step.n}>
              {step.to ? <Link to={step.to} className={`${cls} card-hover`}>{inner}</Link> : <div className={cls}>{inner}</div>}
            </li>
          );
        })}
      </ol>

      {subjectStat && subjectStat.needsRevision > 0 ? (
        <div className="card flex flex-col gap-2 border-warning/30 bg-warning/6 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12.5px] text-muted-foreground">
            <span className="font-semibold text-foreground">{subjectStat.needsRevision} question{subjectStat.needsRevision === 1 ? '' : 's'}</span>{' '}
            in this subject are in your mistake book and still need revision.
          </p>
          <Link to={`/app/library?tab=mistakes&subject=${encodeURIComponent(subject.subjectCode)}`} className="shrink-0">
            <Button size="sm" variant="outline" leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>Open mistake book</Button>
          </Link>
        </div>
      ) : null}

      <Card>
        <CardHeader
          title="Topics"
          description="Sorted by coverage, lowest first — the areas you have touched least appear first."
          icon={<Layers className="h-4 w-4" />}
          action={
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a topic…" className="h-9 pl-8 pr-8 text-[12px]" aria-label="Search topics" />
              {query ? (
                <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Clear search">
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          }
        />
        <CardBody className="pt-2">
          {filteredTopics.length === 0 ? (
            <EmptyState
              title={query ? 'No topic matches' : 'No topics mapped'}
              description={query ? 'Try a different keyword.' : 'This subject has no topics in the imported dataset.'}
            />
          ) : (
            <ul className="divide-y divide-border">
              {filteredTopics.map((topic) => {
                const cov = topic.stat?.coverage ?? 0;
                const acc = topic.stat?.accuracy ?? 0;
                const attempted = topic.stat?.uniqueAttempted ?? 0;
                const status = topic.stat?.status;
                return (
                  <li key={topic.topicCode} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[12.5px] font-medium text-foreground">{topic.topicName}</p>
                        {status ? <Badge tone={STATUS_TONE[status]}>{status}</Badge> : <Badge tone="neutral">not started</Badge>}
                        {topic.stat && topic.stat.needsRevision > 0 ? <Badge tone="warning">{topic.stat.needsRevision} to revise</Badge> : null}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <ProgressBar value={cov} className="max-w-xs flex-1" barClassName="h-1.5" tone={cov >= 60 ? 'success' : cov >= 25 ? 'brand' : 'info'} />
                        <span className="w-9 shrink-0 text-right text-[10.5px] tabular-nums text-muted-foreground">{formatPercent(cov, 0)}</span>
                        <span className="shrink-0 text-[10.5px] text-muted-foreground">
                          {attempted}/{topic.questionCount} · {attempted > 0 ? formatPercent(acc, 0) : '—'}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Link to={`/app/practice?mode=topic&subject=${encodeURIComponent(subject.subjectCode)}&topic=${encodeURIComponent(topic.topicCode)}`}>
                        <Button size="sm" variant="subtle" leftIcon={<Play className="h-3.5 w-3.5" />}>Practise</Button>
                      </Link>
                      <Link to={`/app/pyq?subject=${encodeURIComponent(subject.subjectCode)}&topic=${encodeURIComponent(topic.topicCode)}`}>
                        <Button size="sm" variant="ghost" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>PYQs</Button>
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      <div className={cn('card flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between')}>
        <p className="flex items-start gap-2 text-[11.5px] leading-5 text-muted-foreground">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand dark:text-primary" />
          Coverage uses the latest attempt per question. Accuracy counts every attempt, so a topic you retried and
          improved will reflect both tries.
        </p>
        <Link to={`/app/pyq?subject=${encodeURIComponent(subject.subjectCode)}`} className="shrink-0">
          <Button variant="outline" size="sm">Browse this subject</Button>
        </Link>
      </div>
    </div>
  );
}
