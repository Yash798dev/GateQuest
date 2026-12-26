import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  Activity,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Flame,
  Lightbulb,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  XCircle
} from 'lucide-react';
import { api, getErrorMessage, isPremiumRequired } from '../lib/api';
import { PremiumLock } from '../components/premium/PremiumUI';
import type { AnalyticsResponse, BreakdownStat, TopicStat } from '../lib/types';
import { dayLabel, formatDuration, formatMinutes, formatNumber, formatPercent, relativeTime } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { Tabs } from '../components/ui/Tabs';
import { StatCard } from '../components/ui/StatCard';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/Progress';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { cn } from '../utils/cn';

const CHART_COLORS = {
  primary: 'hsl(var(--primary))',
  success: 'hsl(var(--foreground))',
  warning: 'hsl(var(--warning))',
  danger: 'hsl(var(--destructive))',
  info: 'hsl(var(--muted-foreground))',
  violet: 'hsl(var(--primary))'
};

function heatClass(attempts: number): string {
  if (attempts <= 0) return 'bg-secondary/50';
  if (attempts <= 2) return 'bg-primary/25';
  if (attempts <= 5) return 'bg-primary/45';
  if (attempts <= 10) return 'bg-primary/65';
  return 'bg-primary';
}

function accuracyTone(value: number): 'success' | 'warning' | 'danger' {
  return value >= 70 ? 'success' : value >= 45 ? 'warning' : 'danger';
}

function BreakdownCard({ title, stats }: { title: string; stats: BreakdownStat[] }) {
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
      {stats.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">No data yet.</p>
      ) : (
        stats.map((stat) => (
          <div key={stat.name}>
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-foreground">{stat.name}</span>
              <span className="tabular-nums text-muted-foreground">
                {stat.attempts} · {formatPercent(stat.accuracy, 0)}
              </span>
            </div>
            <ProgressBar value={stat.accuracy} className="mt-1" barClassName="h-1.5" tone={accuracyTone(stat.accuracy)} />
          </div>
        ))
      )}
    </div>
  );
}

function TopicList({ topics, empty }: { topics: TopicStat[]; empty: string }) {
  if (topics.length === 0) {
    return <p className="py-3 text-center text-[11.5px] text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="space-y-1.5">
      {topics.map((topic) => (
        <Link
          key={topic.topicCode}
          to={`/app/practice?mode=topic&topic=${encodeURIComponent(topic.topicCode)}`}
          className="group flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/40 px-2.5 py-2 transition-colors hover:border-primary/40"
        >
          <div className="min-w-0">
            <p className="truncate text-[11.5px] font-medium text-foreground">{topic.topicName}</p>
            <p className="truncate text-[10px] text-muted-foreground">{topic.subjectName} · {topic.attempts} attempts</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Badge tone={topic.status === 'strong' ? 'success' : topic.status === 'weak' ? 'warning' : 'info'}>
              {formatPercent(topic.accuracy, 0)}
            </Badge>
            <ArrowRight className="h-3 w-3 text-muted-foreground transition-colors group-hover:text-brand dark:group-hover:text-primary" />
          </div>
        </Link>
      ))}
    </div>
  );
}

export default function Analytics() {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [tab, setTab] = useState<'overview' | 'breakdown' | 'history'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [range, setRange] = useState<30 | 60 | 91>(30);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<AnalyticsResponse>('/analytics/me');
      setData(result);
    } catch (err) {
      if (isPremiumRequired(err)) setLocked(true);
      else setError(getErrorMessage(err, 'Could not load your analytics.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const chartData = useMemo(() => {
    if (!data) return [];
    return data.dailyActivity.slice(-range).map((day) => ({
      date: day.date,
      label: dayLabel(day.date),
      attempts: day.attempts,
      correct: day.correct,
      accuracy: day.accuracy
    }));
  }, [data, range]);

  const heatmapWeeks = useMemo(() => {
    if (!data) return [] as Array<Array<{ date: string; attempts: number; studyMinutes: number; accuracy: number } | null>>;
    const days = data.dailyActivity;
    if (days.length === 0) return [];
    const first = new Date(`${days[0].date}T00:00:00`);
    const pad = (first.getDay() + 6) % 7; // Monday-first
    const cells: Array<{ date: string; attempts: number; studyMinutes: number; accuracy: number } | null> = [
      ...Array.from({ length: pad }).map(() => null),
      ...days.map((d) => ({ date: d.date, attempts: d.attempts, studyMinutes: d.studyMinutes, accuracy: d.accuracy }))
    ];
    const weeks: Array<Array<(typeof cells)[number]>> = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }, [data]);

  const subjectChart = useMemo(() => {
    if (!data) return [];
    return data.subjectStats
      .filter((s) => s.attempts > 0)
      .sort((a, b) => b.accuracy - a.accuracy)
      .slice(0, 10)
      .map((s) => ({
        name: s.subjectName.length > 22 ? `${s.subjectName.slice(0, 21)}…` : s.subjectName,
        fullName: s.subjectName,
        accuracy: Math.round(s.accuracy),
        coverage: Math.round(s.coverage),
        attempts: s.attempts
      }));
  }, [data]);

  const weakTopics = useMemo(() => (data?.topicStats ?? []).filter((t) => t.status === 'weak' && t.attempts >= 2).slice(0, 6), [data]);
  const strongTopics = useMemo(() => (data?.topicStats ?? []).filter((t) => t.status === 'strong').slice(0, 6), [data]);

  if (loading) return <PageSkeleton />;

  if (locked) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow={<><BarChart3 className="h-3.5 w-3.5" /> Performance</>} title="Analytics" description="Your basic progress (XP, streak, accuracy) stays free on the dashboard." />
        <PremiumLock
          title="Advanced performance analytics is a Premium feature"
          benefits={['Topic-level accuracy and weak-area detection', 'Time-per-question analysis', 'Activity heatmap and score trends', 'Subject-wise mastery']}
        />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  const totals = data.totals;
  const hasActivity = totals.totalAttempts > 0;
  const maxHeat = Math.max(1, ...data.dailyActivity.map((d) => d.attempts));

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><BarChart3 className="h-3.5 w-3.5" /> Performance</>}
        title="Analytics"
        description="Computed from your graded attempts."
        actions={
          <>
            <Button variant="outline" size="sm" loading={loading} onClick={() => void load()} leftIcon={<RefreshCw className="h-4 w-4" />}>Refresh</Button>
            <Link to="/app/practice">
              <Button size="sm" leftIcon={<Target className="h-4 w-4" />}>Practise weak areas</Button>
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Overall accuracy"
          value={hasActivity ? formatPercent(totals.accuracy, 1) : '—'}
          hint={`${formatNumber(totals.correctAttempts)} correct of ${formatNumber(totals.totalAttempts)} attempts`}
          icon={<Target className="h-5 w-5" />}
          tone={accuracyTone(totals.accuracy)}
        />
        <StatCard
          label="Coverage"
          value={formatPercent(totals.coverage, 1)}
          hint={`${formatNumber(totals.uniqueQuestionsAttempted)} of ${formatNumber(totals.availableQuestions)} questions`}
          icon={<TrendingUp className="h-5 w-5" />}
          tone="brand"
        />
        <StatCard
          label="Study time"
          value={formatMinutes(totals.totalStudyMinutes)}
          hint={`${formatDuration(totals.averageTimeSeconds)} average per attempt`}
          icon={<Clock className="h-5 w-5" />}
          tone="info"
        />
        <StatCard
          label="Consistency"
          value={<>{totals.currentStreak}<span className="text-sm font-medium text-muted-foreground"> day streak</span></>}
          hint={`${totals.activeDays} active days in 91 · longest ${totals.longestStreak}`}
          icon={<Flame className="h-5 w-5" />}
          tone="warning"
        />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'breakdown', label: 'Subjects & topics' },
          { value: 'history', label: 'Coverage & history' }
        ]}
      />

      {tab === 'overview' ? (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {/* Activity chart */}
        <Card>
          <CardHeader
            title="Activity over time"
            description="Attempts and correct answers per day (IST)"
            icon={<Activity className="h-4 w-4" />}
            action={
              <div className="flex flex-wrap items-center gap-1">
                {([30, 60, 91] as const).map((value) => (
                  <button
                    key={value}
                    onClick={() => setRange(value)}
                    className={cn(
                      'rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors',
                      range === value
                        ? 'border-primary/50 bg-primary/10 text-brand dark:text-primary'
                        : 'border-border text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {value}d
                  </button>
                ))}
              </div>
            }
          />
          <CardBody className="pt-3">
            {!hasActivity ? (
              <EmptyState
                icon={<BarChart3 className="h-6 w-6" />}
                title="No activity to chart yet"
                description="Solve a few questions and this chart fills in from your real attempts."
                action={<Link to="/app/practice"><Button size="sm">Start practising</Button></Link>}
              />
            ) : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="attemptsFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_COLORS.primary} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={CHART_COLORS.primary} stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="correctFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_COLORS.success} stopOpacity={0.3} />
                        <stop offset="100%" stopColor={CHART_COLORS.success} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} interval={Math.max(0, Math.floor(chartData.length / 7))} />
                    <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} allowDecimals={false} width={30} />
                    <Tooltip
                      contentStyle={{
                        background: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 12,
                        fontSize: 12,
                        color: 'hsl(var(--foreground))'
                      }}
                      labelStyle={{ color: 'hsl(var(--foreground))', fontWeight: 600 }}
                      itemStyle={{ color: 'hsl(var(--muted-foreground))' }}
                    />
                    <Area type="monotone" dataKey="attempts" name="Attempts" stroke={CHART_COLORS.primary} strokeWidth={2} fill="url(#attemptsFill)" />
                    <Area type="monotone" dataKey="correct" name="Correct" stroke={CHART_COLORS.success} strokeWidth={2} fill="url(#correctFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        {/* Heatmap */}
        <Card>
          <CardHeader title="91-day activity" description="Darker cells mean more attempts that day" icon={<Flame className="h-4 w-4" />} />
          <CardBody className="pt-3">
            <div className="overflow-x-auto pb-1">
              <div className="flex gap-1">
                <div className="mr-1 flex flex-col justify-between py-0.5 text-[9px] text-muted-foreground">
                  <span>Mon</span>
                  <span>Wed</span>
                  <span>Fri</span>
                </div>
                <div className="flex gap-1">
                  {heatmapWeeks.map((week, weekIndex) => (
                    <div key={weekIndex} className="flex flex-col gap-1">
                      {week.map((day, dayIndex) =>
                        day ? (
                          <div
                            key={day.date}
                            title={`${dayLabel(day.date)} · ${day.attempts} attempts · ${day.studyMinutes} min · ${formatPercent(day.accuracy, 0)} accuracy`}
                            className={cn('h-3 w-3 rounded-[3px] transition-transform hover:scale-125', heatClass(day.attempts))}
                          />
                        ) : (
                          <div key={`pad-${weekIndex}-${dayIndex}`} className="h-3 w-3" />
                        )
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <div className="flex items-center gap-1 text-[9px] text-muted-foreground">
                <span>Less</span>
                {[0, 1, 3, 6, 12].map((value) => (
                  <span key={value} className={cn('h-2.5 w-2.5 rounded-[2px]', heatClass(value))} />
                ))}
                <span>More</span>
              </div>
              <span className="text-[9.5px] text-muted-foreground">Max {maxHeat} in a day</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3">
              <div>
                <p className="font-display text-lg font-bold text-foreground">{totals.activeDays}</p>
                <p className="text-[10px] text-muted-foreground">Active days</p>
              </div>
              <div>
                <p className="font-display text-lg font-bold text-foreground">{totals.currentActivityStreak}</p>
                <p className="text-[10px] text-muted-foreground">Current activity run</p>
              </div>
            </div>
          </CardBody>
        </Card>
      </div>

      ) : null}

      {tab === 'breakdown' ? (
        <>
      {/* Subject accuracy */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Subject accuracy" description="Attempt-level accuracy, strongest first" icon={<BarChart3 className="h-4 w-4" />} />
          <CardBody className="pt-3">
            {subjectChart.length === 0 ? (
              <EmptyState title="No subject data yet" description="Attempt a question to start measuring accuracy." />
            ) : (
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={subjectChart} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                    <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} unit="%" />
                    <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                    <Tooltip
                      cursor={{ fill: 'hsl(var(--secondary) / 0.4)' }}
                      contentStyle={{
                        background: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 12,
                        fontSize: 12
                      }}
                      formatter={(value: number, _name: string, item: { payload?: { fullName?: string; attempts?: number } }) => [
                        `${value}% · ${item.payload?.attempts ?? 0} attempts`,
                        item.payload?.fullName ?? 'Accuracy'
                      ]}
                    />
                    <Bar dataKey="accuracy" radius={[0, 6, 6, 0]} barSize={16}>
                      {subjectChart.map((entry) => (
                        <Cell
                          key={entry.fullName}
                          fill={entry.accuracy >= 70 ? CHART_COLORS.primary : entry.accuracy >= 45 ? CHART_COLORS.info : CHART_COLORS.danger}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Difficulty & type" description="Where your accuracy holds up" icon={<Target className="h-4 w-4" />} />
            <CardBody className="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-2">
              <BreakdownCard title="By difficulty" stats={data.difficultyStats} />
              <BreakdownCard title="By question type" stats={data.typeStats} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Marks & mocks" description="Net marks under GATE marking" icon={<Trophy className="h-4 w-4" />} />
            <CardBody className="pt-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-border bg-surface/40 px-2 py-2.5">
                  <p className={cn('font-display text-lg font-bold', totals.totalNetMarks >= 0 ? 'text-success' : 'text-destructive')}>
                    {totals.totalNetMarks > 0 ? '+' : ''}{totals.totalNetMarks}
                  </p>
                  <p className="text-[10px] text-muted-foreground">Net marks</p>
                </div>
                <div className="rounded-xl border border-border bg-surface/40 px-2 py-2.5">
                  <p className="font-display text-lg font-bold text-foreground">{totals.mockTestsTaken}</p>
                  <p className="text-[10px] text-muted-foreground">Mocks</p>
                </div>
                <div className="rounded-xl border border-border bg-surface/40 px-2 py-2.5">
                  <p className="font-display text-lg font-bold text-foreground">{totals.revisedQuestions}</p>
                  <p className="text-[10px] text-muted-foreground">Revised</p>
                </div>
              </div>
              <div className="mt-3 space-y-1.5 text-[11px] text-muted-foreground">
                <p className="flex items-center justify-between"><span>Latest incorrect questions</span><span className="font-medium text-foreground">{totals.latestIncorrectQuestions}</span></p>
                <p className="flex items-center justify-between"><span>Skipped questions</span><span className="font-medium text-foreground">{totals.skippedCount}</span></p>
                <p className="flex items-center justify-between"><span>Current level</span><span className="font-medium text-foreground">{totals.level.level} · {totals.level.name}</span></p>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      {/* Topics + recommendations */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="min-w-0">
          <CardHeader title="Weak topics" description="Below 60% accuracy, at least two attempts" icon={<XCircle className="h-4 w-4" />} />
          <CardBody className="pt-3">
            <TopicList topics={weakTopics} empty="No weak topics detected yet. Keep practising to calibrate." />
          </CardBody>
        </Card>
        <Card className="min-w-0">
          <CardHeader title="Strong topics" description="75%+ accuracy" icon={<CheckCircle2 className="h-4 w-4" />} />
          <CardBody className="pt-3">
            <TopicList topics={strongTopics} empty="Strong topics appear once a topic crosses 75% accuracy." />
          </CardBody>
        </Card>
        <Card className="min-w-0">
          <CardHeader title="Recommendations" description="Deterministic, based on your data" icon={<Lightbulb className="h-4 w-4" />} />
          <CardBody className="pt-3">
            {data.recommendations.length === 0 ? (
              <p className="py-3 text-center text-[11.5px] text-muted-foreground">No recommendations right now.</p>
            ) : (
              <div className="space-y-2">
                {data.recommendations.slice(0, 5).map((rec) => (
                  <div key={`${rec.type}-${rec.title}`} className="rounded-lg border border-border bg-surface/40 px-2.5 py-2">
                    <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
                      <Sparkles className="h-3 w-3 text-brand dark:text-primary" /> {rec.title}
                    </p>
                    <p className="mt-0.5 text-[10.5px] leading-4 text-muted-foreground">{rec.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>

        </>
      ) : null}

      {tab === 'history' ? (
        <>
      {/* Untouched + recent */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title="Untouched topics" description="Largest pools you have not attempted yet" icon={<BookOpen className="h-4 w-4" />} />
          <CardBody className="pt-3">
            {data.untouchedTopics.length === 0 ? (
              <p className="py-3 text-center text-[11.5px] text-muted-foreground">You have touched every topic with questions. Impressive.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {data.untouchedTopics.map((topic, index) => (
                  <Link
                    key={`${topic.topicCode}-${index}`}
                    to={`/app/practice?mode=topic&topic=${encodeURIComponent(topic.topicCode)}`}
                    className="max-w-full break-words rounded-lg border border-border bg-surface/50 px-2 py-1 text-[10.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    title={`${topic.subjectName} · ${topic.totalAvailable} questions`}
                  >
                    {topic.topicName} <span className="text-[9px] opacity-70">({topic.totalAvailable})</span>
                  </Link>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        <Card className="min-w-0">
          <CardHeader title="Recent attempts" description="Your latest graded questions" icon={<Clock className="h-4 w-4" />} />
          <CardBody className="pt-2">
            {data.recentAttempts.length === 0 ? (
              <EmptyState title="No attempts yet" description="Your recent history will appear here." />
            ) : (
              <ul className="divide-y divide-border">
                {data.recentAttempts.map((attempt) => (
                  <li key={attempt.id}>
                    <Link to={`/app/pyq?questionId=${attempt.questionId}`} className="flex items-start gap-2.5 py-2 transition-colors hover:bg-surface/50">
                      <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md', attempt.isCorrect ? 'bg-success/12 text-success' : 'bg-destructive/12 text-destructive')}>
                        {attempt.isCorrect ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11.5px] text-foreground">{attempt.questionExcerpt}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {attempt.year ?? '—'} · {attempt.subjectName} · {attempt.type ?? '—'} · {relativeTime(attempt.attemptedAt)}
                        </p>
                      </div>
                      <span className={cn('shrink-0 text-[10.5px] font-semibold tabular-nums', attempt.marksObtained > 0 ? 'text-success' : attempt.marksObtained < 0 ? 'text-destructive' : 'text-muted-foreground')}>
                        {attempt.marksObtained > 0 ? '+' : ''}{attempt.marksObtained}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

        </>
      ) : null}

      <p className="pb-2 text-center text-[10.5px] text-muted-foreground">
        Generated {relativeTime(data.generatedAt)} · day {data.day} (IST) · {formatNumber(data.topicStats.length)} topics measured · weekday labels shown Monday-first
      </p>
    </div>
  );
}
