import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Flame,
  Gift,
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
import { toast } from '../store/toastStore';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProgressBar, Ring } from '../components/ui/Progress';
import { HelpGuide } from '../components/HelpGuide';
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
  revision: RefreshCw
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
  const Icon = QUEST_ICONS[quest.metric] ?? Sparkles;
  const claimable = quest.completed && !quest.claimed;

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface/40 px-3 py-2.5">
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
          <p className="truncate text-[13px] font-medium text-foreground">{quest.title}</p>
          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-muted-foreground">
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
          <span className="shrink-0 text-[10px] font-bold text-brand dark:text-primary">+{quest.xp} XP</span>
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

  if (loading) {
    return <PageSkeleton />;
  }

  if (error || !data) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => { setLoading(true); void load(); }} />
      </Card>
    );
  }

  const stats = data.stats;
  const level = data.level;
  const inProgress = data.mockSummary.inProgressTests;
  const firstName = (user?.displayName ?? 'there').split(' ')[0];
  const isNew = stats.totalAttempts === 0;

  return (
    <div className="stagger space-y-4 sm:space-y-5">
      {/* Player hero */}
      <section className="relative overflow-hidden rounded-3xl border border-primary/30 bg-card p-5 shadow-card dark:shadow-card-dark sm:p-6">
        <div className="glow-orb -right-10 -top-16 h-56 w-56 animate-float bg-primary/25" aria-hidden />
        <div className="glow-orb -bottom-24 left-1/3 h-48 w-48 bg-violet/10" aria-hidden />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <Ring value={level.progressPercent} max={100} size={88} stroke={8}>
              <span className="font-display text-2xl font-extrabold leading-none text-foreground">{level.level}</span>
              <span className="mt-0.5 text-[8.5px] font-bold uppercase tracking-widest text-muted-foreground">level</span>
            </Ring>
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-brand dark:text-primary">
                {greeting()}, {firstName}
              </p>
              <h1 className="gradient-text mt-0.5 font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
                {level.name}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/20 px-2.5 py-1 text-[11px] font-bold text-foreground dark:text-primary">
                  <Zap className="h-3 w-3" /> {formatNumber(data.progress.totalXP)} XP
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface/60 px-2.5 py-1 text-[11px] font-semibold text-foreground">
                  <Flame className="h-3 w-3 text-warning" /> {data.progress.currentStreak} day streak
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link to="/app/practice">
              <Button size="lg" leftIcon={<Play className="h-4 w-4" />} data-testid="home-start-practice">
                {isNew ? 'Start practising' : 'Continue practice'}
              </Button>
            </Link>
            <Link to="/app/mock-tests">
              <Button size="lg" variant="outline" leftIcon={<Timer className="h-4 w-4" />}>
                Take a mock
              </Button>
            </Link>
          </div>
        </div>

      </section>

      {isNew ? (
        <Card className="border-primary/30">
          <CardBody className="p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-brand dark:text-primary">New here? Start with these</p>
                <h2 className="mt-1 font-display text-lg font-bold text-foreground">Three easy steps to get going</h2>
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
                    <span className="block text-[13px] font-semibold text-foreground group-hover:text-brand dark:group-hover:text-primary">
                      {step.title}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-5 text-muted-foreground">{step.body}</span>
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
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                Started {relativeTime(inProgress[0].startedAt)} · the timer is still running
              </p>
            </div>
          </div>
          <Link to={`/app/mock-tests/${inProgress[0].id}/run`} className="shrink-0">
            <Button size="sm" rightIcon={<ArrowRight className="h-4 w-4" />}>Resume mock</Button>
          </Link>
        </div>
      ) : null}

      {/* Compact stat strip */}
      <div className="card grid grid-cols-3 divide-x divide-border overflow-hidden">
        {[
          {
            label: 'Solved',
            value: <>{formatNumber(stats.uniqueAttempted)}<span className="text-xs font-medium text-muted-foreground"> / {formatNumber(stats.totalQuestions)}</span></>,
            icon: Target
          },
          {
            label: 'Accuracy',
            value: formatPercent(stats.accuracy, 1),
            icon: BarChart3
          },
          {
            label: 'Mocks',
            value: String(data.mockSummary.completed),
            icon: Trophy
          }
        ].map((item) => (
          <div key={item.label} className="px-2.5 py-3.5 sm:px-5 sm:py-4">
            <div className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground sm:text-[10px]">
              <item.icon className="hidden h-3.5 w-3.5 shrink-0 text-brand dark:text-primary sm:block" />
              <span className="truncate">{item.label}</span>
            </div>
            <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">{item.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        {/* Today's missions */}
        <div className="space-y-4 lg:col-span-5">
          <Card>
            <CardHeader
              title="Today’s missions"
              description={`${quests?.completedCount ?? 0} of ${quests?.quests.length ?? 0} complete · resets at midnight IST`}
              icon={<Target className="h-4 w-4" />}
              action={
                claimable ? (
                  <Button size="sm" variant="subtle" loading={claiming} onClick={claim} leftIcon={<Gift className="h-3.5 w-3.5" />}>
                    Claim XP
                  </Button>
                ) : null
              }
            />
            <CardBody className="space-y-2 pt-3">
              {quests && quests.quests.length > 0 ? (
                quests.quests.map((quest) => (
                  <QuestRow key={quest.code} quest={quest} onClaim={claim} claiming={claiming} />
                ))
              ) : (
                <EmptyState title="No missions today" description="Daily missions appear once the day begins." />
              )}
            </CardBody>
          </Card>

          {data.weakTopics.length > 0 ? (
            <Card>
              <CardHeader
                title="Train your weak spots"
                description="Topics below 70% accuracy — quick XP when you fix them"
                icon={<Flame className="h-4 w-4" />}
                action={
                  <Link to="/app/practice?mode=weak" className="text-xs font-medium text-brand hover:underline dark:text-primary">
                    Practice all
                  </Link>
                }
              />
              <CardBody className="pt-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {data.weakTopics.slice(0, 4).map((topic) => (
                    <Link
                      key={topic.topicCode}
                      to={`/app/practice?mode=topic&topic=${encodeURIComponent(topic.topicCode)}`}
                      className="group flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface/40 px-3 py-2.5 transition-colors hover:border-primary/50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-medium text-foreground">{topic.topicName}</p>
                        <p className="truncate text-[10.5px] text-muted-foreground">{topic.subjectName}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge tone="danger">{formatPercent(topic.accuracy, 0)}</Badge>
                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground transition-colors group-hover:text-brand dark:group-hover:text-primary" />
                      </div>
                    </Link>
                  ))}
                </div>
              </CardBody>
            </Card>
          ) : null}
        </div>

      </div>

      <HelpGuide open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
