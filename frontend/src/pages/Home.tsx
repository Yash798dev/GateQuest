import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Gift,
  Layers,
  Play,
  RefreshCw,
  Sparkles,
  Target,
  Timer,
  Trophy,
  Zap
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { HomeResponse, QuestsResponse } from '../lib/types';
import { formatNumber, formatPercent, relativeTime } from '../lib/format';
import { useAuthStore } from '../store/authStore';
import { useEngagementStore } from '../store/engagementStore';
import { InactiveDashboard } from '../components/engagement/InactiveDashboard';
import { toast } from '../store/toastStore';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { ProgressBar } from '../components/ui/Progress';
import { HelpGuide } from '../components/HelpGuide';
import { ActivityChart } from '../components/ActivityChart';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { cn } from '../utils/cn';

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const QUEST_ICONS: Record<string, typeof Target> = {
  questions: Target,
  correct: CheckCircle2,
  study_minutes: Clock,
  mock: Timer,
  revision: RefreshCw,
  // Icon names sent with each quest.
  zap: Zap,
  layers: Layers,
  'rotate-ccw': RefreshCw,
  crosshair: Target,
  target: Target,
  timer: Timer
};

function QuestRow({
  quest,
  onClaim,
  claiming
}: {
  quest: QuestsResponse['quests'][number];
  onClaim: () => void;
  claiming: boolean;
}) {
  const Icon = QUEST_ICONS[quest.icon] ?? QUEST_ICONS[quest.metric] ?? Sparkles;
  const claimable = quest.completed && !quest.claimed;

  return (
    <div className="flex items-center gap-3 py-2.5">
      <span
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
          quest.claimed
            ? 'bg-success/10 text-success'
            : quest.completed
              ? 'bg-primary/25 text-brand dark:text-primary'
              : 'bg-secondary text-muted-foreground'
        )}
      >
        {quest.claimed ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-medium text-foreground">{quest.title}</p>
          <span className="shrink-0 text-2xs font-semibold tabular-nums text-muted-foreground">
            {Math.min(quest.current, quest.target)}/{quest.target}
          </span>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <ProgressBar
            value={quest.progressPercent}
            className="flex-1"
            barClassName="h-1.5"
            tone={quest.claimed ? 'success' : quest.completed ? 'brand' : 'info'}
          />
          <span className="shrink-0 text-2xs font-bold text-brand dark:text-primary">+{quest.xp} XP</span>
        </div>
      </div>
      {claimable ? (
        <Button size="sm" variant="subtle" loading={claiming} onClick={onClaim} className="shrink-0 px-2.5">
          Claim
        </Button>
      ) : null}
    </div>
  );
}

export default function HomePage() {
  const user = useAuthStore((s) => s.user);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const [data, setData] = useState<HomeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const engagement = useEngagementStore((s) => s.data);
  const engagementLoaded = useEngagementStore((s) => s.loaded);

  const load = useCallback(async () => {
    setError(null);
    try {
      const home = await api.get<HomeResponse>('/home');
      setData(home);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load your dashboard.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void fetchMe();
  }, [load, fetchMe]);

  const claim = async () => {
    setClaiming(true);
    try {
      const result = await api.post<{ xpAwarded: number; status: QuestsResponse }>('/gamification/quests/claim');
      if (result.xpAwarded > 0) {
        toast.xp(`+${result.xpAwarded} XP claimed`, 'Daily missions complete. Come back tomorrow for new ones.');
      } else {
        toast.info('Nothing to claim yet', 'Finish a mission to unlock its XP.');
      }
      await load();
      await fetchMe();
    } catch (err) {
      toast.error('Could not claim quests', getErrorMessage(err));
    } finally {
      setClaiming(false);
    }
  };

  const quests = data?.quests;
  const claimable = useMemo(
    () => quests?.quests.some((q) => q.completed && !q.claimed) ?? false,
    [quests]
  );

  if (loading || (data?.stats.totalAttempts === 0 && !engagementLoaded)) {
    return <PageSkeleton />;
  }

  if (error || !data) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => { setLoading(true); void load(); }} />
      </Card>
    );
  }

  if (data.stats.totalAttempts === 0 && engagement?.inactiveDashboard) {
    return <InactiveDashboard state={engagement} home={data} />;
  }

  const stats = data.stats;
  const level = data.level;
  const inProgress = data.mockSummary.inProgressTests;
  const firstName = (user?.displayName ?? 'there').split(' ')[0];
  const isNew = stats.totalAttempts === 0;

  return (
    <div className="stagger space-y-4 sm:space-y-5">
      <section className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display font-bold text-foreground text-page">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Level {level.level} · {level.name} · {formatNumber(data.progress.totalXP)} XP · {data.progress.currentStreak} day streak
          </p>
          <ProgressBar value={level.progressPercent} className="mt-3 max-w-sm [&>div]:h-1.5" />
          <p className="mt-1 text-2xs text-muted-foreground">
            {level.isMaxLevel ? 'Every level unlocked' : `${formatNumber(level.xpToNextLevel)} XP to ${level.nextLevelName}`}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link to="/app/practice">
            <Button leftIcon={<Play className="h-4 w-4" />} data-testid="home-start-practice">
              {isNew ? 'Start practising' : 'Continue practice'}
            </Button>
          </Link>
          <Link to="/app/mock-tests">
            <Button variant="outline" leftIcon={<Timer className="h-4 w-4" />}>Take a mock</Button>
          </Link>
        </div>
      </section>

      {isNew ? (
        <Card className="border-primary/30">
          <CardBody className="p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-2xs font-bold uppercase tracking-caps text-brand dark:text-primary">New here? Start with these</p>
                <h2 className="mt-1 font-display font-bold text-foreground text-card">Three easy steps to get going</h2>
              </div>
              <Button size="sm" variant="outline" onClick={() => setHelpOpen(true)}>
                Open quick guide
              </Button>
            </div>
            <div className="stagger mt-4 grid gap-2.5 md:grid-cols-3">
              {[
                { to: '/app/practice', icon: Target, title: '1 · Solve 10 questions', body: 'Quick mixed practice, graded instantly.' },
                { to: '/app/pyq', icon: BookOpen, title: '2 · Browse PYQs', body: 'Explore previous-year GATE questions for your department.' },
                { to: '/app/mock-tests', icon: Timer, title: '3 · Take a mock exam', body: 'A full proctored paper with timer and calculator.' }
              ].map((step) => (
                <Link
                  key={step.to}
                  to={step.to}
                  className="group flex items-start gap-3 rounded-2xl border border-border bg-surface/40 p-3.5 transition-all hover:-translate-y-1 hover:border-primary/60 hover:bg-surface hover:shadow-glow"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/25 text-brand dark:text-primary">
                    <step.icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground group-hover:text-brand dark:group-hover:text-primary">
                      {step.title}
                    </span>
                    <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{step.body}</span>
                  </span>
                </Link>
              ))}
            </div>
          </CardBody>
        </Card>
      ) : null}

      {inProgress.length > 0 ? (
        <div className="card flex flex-col gap-3 border-primary/35 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-brand dark:text-primary">
              <Timer className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">Mock in progress · {inProgress[0].testName}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Started {relativeTime(inProgress[0].startedAt)} · the timer is still running
              </p>
            </div>
          </div>
          <Link to={`/app/mock-tests/${inProgress[0].id}/run`} className="shrink-0">
            <Button size="sm" rightIcon={<ArrowRight className="h-4 w-4" />}>Resume mock</Button>
          </Link>
        </div>
      ) : null}

      {/* Stat tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: 'Solved',
            value: formatNumber(stats.uniqueAttempted),
            hint: `of ${formatNumber(stats.totalQuestions)} questions`,
            icon: Target,
            to: '/app/subjects'
          },
          {
            label: 'Accuracy',
            value: formatPercent(stats.accuracy, 1),
            hint: `${formatNumber(stats.totalAttempts)} attempts`,
            icon: BarChart3,
            to: '/app/analytics'
          },
          {
            label: 'Mocks',
            value: String(data.mockSummary.completed),
            hint: data.mockSummary.completed ? `${formatPercent(data.mockSummary.averageScorePercent, 0)} average score` : 'Take your first one',
            icon: Trophy,
            to: '/app/mock-tests'
          },
          {
            label: 'To revise',
            value: formatNumber(stats.mistakesToRevise),
            hint: `${formatNumber(stats.bookmarkedCount)} bookmarked`,
            icon: RefreshCw,
            to: '/app/library?tab=mistakes'
          }
        ].map((item) => (
          <Link key={item.label} to={item.to} className="card card-hover p-4">
            <p className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              <item.icon className="h-4 w-4 text-brand dark:text-primary" /> {item.label}
            </p>
            <p className="mt-2 font-display text-2xl font-bold tracking-tight text-foreground">{item.value}</p>
            <p className="truncate text-xs text-muted-foreground">{item.hint}</p>
          </Link>
        ))}
      </div>

      <div className={cn('grid grid-cols-1 items-start gap-4', data.activity && !isNew && 'lg:grid-cols-2')}>
        {data.activity && !isNew ? (
          <Card>
            <CardHeader title="Your last two weeks" description="Answers per day" />
            <CardBody className="pt-3">
              <ActivityChart days={data.activity} />
            </CardBody>
          </Card>
        ) : null}

        <Card>
          <CardHeader
            title="Today’s missions"
            description={`${quests?.completedCount ?? 0} of ${quests?.quests.length ?? 0} complete`}
            action={
              claimable ? (
                <Button size="sm" variant="subtle" loading={claiming} onClick={claim} leftIcon={<Gift className="h-3.5 w-3.5" />}>
                  Claim XP
                </Button>
              ) : null
            }
          />
          <CardBody className="divide-y divide-border pt-2">
            {quests && quests.quests.length > 0 ? (
              quests.quests.map((quest) => <QuestRow key={quest.code} quest={quest} onClaim={claim} claiming={claiming} />)
            ) : (
              <EmptyState title="No missions today" description="Daily missions appear once the day begins." />
            )}
          </CardBody>
        </Card>
      </div>

      {data.weakTopics.length > 0 ? (
        <Card>
          <CardHeader
            title="What to work on next"
            description="Topics below 70% accuracy"
            action={
              <Link to="/app/practice?mode=weak" className="text-xs font-medium text-brand hover:underline dark:text-primary">
                Practise all
              </Link>
            }
          />
          <CardBody className="grid grid-cols-1 gap-x-6 pt-2 sm:grid-cols-2">
            {data.weakTopics.slice(0, 4).map((topic) => (
              <Link
                key={topic.topicCode}
                to={`/app/practice?mode=topic&topic=${encodeURIComponent(topic.topicCode)}`}
                className="group flex items-center justify-between gap-3 border-b border-border py-2.5"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">{topic.topicName}</span>
                  <span className="block truncate text-2xs text-muted-foreground">{topic.subjectName}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs font-semibold tabular-nums text-muted-foreground">
                  {formatPercent(topic.accuracy, 0)}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </CardBody>
        </Card>
      ) : null}

      <HelpGuide open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
