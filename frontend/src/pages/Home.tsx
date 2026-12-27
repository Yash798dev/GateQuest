import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BarChart3,
  BookOpen,
  Bot,
  CalendarDays,
  CheckCircle2,
  Clock,
  Flame,
  Gift,
  History,
  Layers,
  StickyNote,
  Play,
  RefreshCw,
  Sparkles,
  Target,
  Timer,
  Trophy,
  XCircle,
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
import { ActivityChart } from '../components/ActivityChart';
import { subjectIcon } from '../lib/subjectIcon';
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

const SHORTCUTS = [
  { to: '/app/practice', label: 'Practice sets', hint: 'Build your own', icon: Target },
  { to: '/app/subjects', label: 'By subject', hint: 'Topic by topic', icon: Layers },
  { to: '/app/pyq', label: 'Previous years', hint: 'Real papers', icon: BookOpen },
  { to: '/app/mock-tests', label: 'Mock exams', hint: 'Timed, full length', icon: Timer },
  { to: '/app/library?tab=mistakes', label: 'Mistake book', hint: 'Fix weak answers', icon: StickyNote },
  { to: '/app/planner', label: 'Study plan', hint: 'Plan your week', icon: CalendarDays },
  { to: '/app/analytics', label: 'Analytics', hint: 'See your trend', icon: BarChart3 },
  { to: '/app/tutor', label: 'AI tutor', hint: 'Ask a doubt', icon: Bot }
];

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
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface/60 px-2.5 py-1 text-[11px] font-semibold text-foreground">
                  <Trophy className="h-3 w-3 text-brand dark:text-primary" /> Best {data.progress.longestStreak}
                </span>
              </div>
              <p className="mt-2 text-[11.5px] text-muted-foreground">
                {level.isMaxLevel ? 'Every level unlocked' : `${formatNumber(level.xpToNextLevel)} XP to ${level.nextLevelName}`}
              </p>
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

      {/* Stat tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: 'Solved',
            value: formatNumber(stats.uniqueAttempted),
            hint: `of ${formatNumber(stats.totalQuestions)} questions`,
            icon: Target,
            meter: stats.coverage,
            to: '/app/subjects'
          },
          {
            label: 'Accuracy',
            value: formatPercent(stats.accuracy, 1),
            hint: `${formatNumber(stats.totalAttempts)} attempts`,
            icon: BarChart3,
            meter: stats.accuracy,
            to: '/app/analytics'
          },
          {
            label: 'Mocks',
            value: String(data.mockSummary.completed),
            hint: data.mockSummary.completed ? `${formatPercent(data.mockSummary.averageScorePercent, 0)} average score` : 'Take your first one',
            icon: Trophy,
            meter: data.mockSummary.averageScorePercent,
            to: '/app/mock-tests'
          },
          {
            label: 'To revise',
            value: formatNumber(stats.mistakesToRevise),
            hint: `${formatNumber(stats.bookmarkedCount)} bookmarked`,
            icon: RefreshCw,
            meter: stats.mistakesTotal ? ((stats.mistakesTotal - stats.mistakesToRevise) / stats.mistakesTotal) * 100 : 0,
            to: '/app/library?tab=mistakes'
          }
        ].map((item) => (
          <Link key={item.label} to={item.to} className="card card-hover group relative overflow-hidden p-4">
            <item.icon
              className="pointer-events-none absolute -right-3 -top-3 h-20 w-20 text-foreground/[0.04] transition-transform duration-500 group-hover:rotate-12 group-hover:scale-110"
              aria-hidden
            />
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-brand dark:text-primary">
              <item.icon className="h-4 w-4" />
            </span>
            <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.label}</p>
            <p className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{item.value}</p>
            <p className="truncate text-[11px] text-muted-foreground">{item.hint}</p>
            <ProgressBar value={item.meter} className="mt-2.5 [&>div]:h-1" />
          </Link>
        ))}
      </div>

      {/* Shortcuts */}
      <nav aria-label="Shortcuts" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
        {SHORTCUTS.map((item, i) => (
          <motion.div key={item.to} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + i * 0.04 }} whileHover={{ y: -4 }}>
            <Link
              to={item.to}
              className="group flex h-full flex-col items-center rounded-2xl border border-border bg-card px-2 py-3.5 text-center transition-colors hover:border-primary/60 hover:bg-primary/5"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-secondary text-foreground transition-all duration-300 group-hover:-rotate-6 group-hover:bg-primary group-hover:text-primary-foreground">
                <item.icon className="h-5 w-5" />
              </span>
              <span className="mt-2 text-[12px] font-semibold leading-4 text-foreground">{item.label}</span>
              <span className="mt-0.5 text-[10px] leading-4 text-muted-foreground">{item.hint}</span>
            </Link>
          </motion.div>
        ))}
      </nav>

      {data.activity && data.activity.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader title="Your last two weeks" description="Answers per day" icon={<BarChart3 className="h-4 w-4" />} />
            <CardBody className="pt-3">
              <ActivityChart days={data.activity} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Recent badges"
              description={`${data.achievements.earnedCount} earned so far`}
              icon={<Award className="h-4 w-4" />}
              action={
                <Link to="/app/achievements" className="text-xs font-medium text-brand hover:underline dark:text-primary">
                  See all
                </Link>
              }
            />
            <CardBody className="space-y-2 pt-3">
              {data.achievements.recent.length === 0 ? (
                <p className="py-5 text-center text-[12px] text-muted-foreground">Answer your first question to earn a badge.</p>
              ) : (
                data.achievements.recent.map((badge) => (
                  <div key={badge.code} className="flex items-center gap-3 rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/10 to-transparent px-3 py-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-glow">
                      <Award className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] font-semibold text-foreground">{badge.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{badge.description}</span>
                    </span>
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {/* Today's missions */}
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

          <Card>
            <CardHeader
              title="Subject progress"
              description="Questions solved in each subject"
              icon={<Layers className="h-4 w-4" />}
              action={
                <Link to="/app/subjects" className="text-xs font-medium text-brand hover:underline dark:text-primary">
                  All subjects
                </Link>
              }
            />
            <CardBody className="space-y-1 pt-3">
              {data.subjectOverview.slice(0, 6).map((subject) => {
                const Icon = subjectIcon(subject.subjectName);
                return (
                  <Link
                    key={subject.subjectCode}
                    to={`/app/subjects/${encodeURIComponent(subject.subjectCode)}`}
                    className="group flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface/60"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-brand transition-transform group-hover:scale-110 dark:text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-2">
                        <span className="truncate text-[12.5px] font-medium text-foreground">{subject.subjectName}</span>
                        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                          {subject.attempted}/{subject.available}
                        </span>
                      </span>
                      <ProgressBar value={subject.coverage} className="mt-1.5 [&>div]:h-1.5" />
                    </span>
                  </Link>
                );
              })}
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

          {data.recentAttempts.length > 0 ? (
            <Card>
              <CardHeader title="Recently answered" description="Pick up where you left off" icon={<History className="h-4 w-4" />} />
              <CardBody className="space-y-1 pt-3">
                {data.recentAttempts.slice(0, 5).map((attempt) =>
                  attempt.question ? (
                    <Link
                      key={attempt.id}
                      to={`/app/pyq?questionId=${attempt.questionId}`}
                      className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface/60"
                    >
                      {attempt.isCorrect ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-label="Correct" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-destructive" aria-label="Incorrect" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-foreground">{attempt.question.subjectName}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          GATE {attempt.question.year} · Q.{attempt.question.questionNumber} · {relativeTime(attempt.attemptedAt)}
                        </span>
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    </Link>
                  ) : null
                )}
              </CardBody>
            </Card>
          ) : null}
      </div>

      <HelpGuide open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
