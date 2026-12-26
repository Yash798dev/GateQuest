import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Brain,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Crosshair,
  Flame,
  Footprints,
  GraduationCap,
  Layers,
  Lock,
  Medal,
  RotateCcw,
  Sparkles,
  Star,
  Swords,
  Target,
  Timer,
  Trophy,
  Zap
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { Achievement, AchievementsResponse, QuestsResponse } from '../lib/types';
import { formatDateTime, formatNumber, formatPercent } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { StatCard } from '../components/ui/StatCard';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProgressBar, Ring } from '../components/ui/Progress';
import { Tabs } from '../components/ui/Tabs';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { toast } from '../store/toastStore';
import { useAuthStore } from '../store/authStore';
import { cn } from '../utils/cn';

const ICONS: Record<string, typeof Trophy> = {
  footprints: Footprints,
  flame: Flame,
  target: Target,
  sparkles: Sparkles,
  'graduation-cap': GraduationCap,
  'check-circle': CheckCircle2,
  layers: Layers,
  crosshair: Crosshair,
  'rotate-ccw': RotateCcw,
  'clipboard-check': ClipboardCheck,
  swords: Swords,
  zap: Zap,
  timer: Timer,
  award: Award,
  medal: Medal,
  star: Star,
  brain: Brain,
  'calendar-check': CalendarCheck
};

function AchievementIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = ICONS[icon] ?? Trophy;
  return <Icon className={className} />;
}

type CategoryTab = 'all' | string;

export default function Achievements() {
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const [data, setData] = useState<AchievementsResponse | null>(null);
  const [quests, setQuests] = useState<QuestsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryTab>('all');
  const [claiming, setClaiming] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [achievementsData, questsData] = await Promise.all([
        api.get<AchievementsResponse>('/gamification/achievements'),
        api.get<QuestsResponse>('/gamification/quests').catch(() => null)
      ]);
      setData(achievementsData);
      setQuests(questsData);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load your achievements.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const categories = useMemo(() => {
    if (!data) return [] as string[];
    return Array.from(new Set(data.achievements.map((a) => a.category))).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const filtered = useMemo(() => {
    if (!data) return [] as Achievement[];
    const list = category === 'all' ? data.achievements : data.achievements.filter((a) => a.category === category);
    return [...list].sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      if (a.unlocked && b.unlocked) {
        return new Date(b.earnedAt ?? 0).getTime() - new Date(a.earnedAt ?? 0).getTime();
      }
      const aPct = a.progress.target > 0 ? a.progress.current / a.progress.target : 0;
      const bPct = b.progress.target > 0 ? b.progress.current / b.progress.target : 0;
      return bPct - aPct;
    });
  }, [category, data]);

  const claim = async () => {
    setClaiming(true);
    try {
      const result = await api.post<{ xpAwarded: number; status: QuestsResponse }>('/gamification/quests/claim');
      if (result.xpAwarded > 0) {
        toast.xp(`+${result.xpAwarded} XP`, 'Daily quest rewards claimed.');
      } else {
        toast.info('Nothing to claim yet', 'Complete a quest to collect its XP.');
      }
      setQuests(result.status);
      void fetchMe();
      void load();
    } catch (err) {
      toast.error('Could not claim quests', getErrorMessage(err));
    } finally {
      setClaiming(false);
    }
  };

  if (loading) return <PageSkeleton />;

  if (error || !data) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  const level = data.level;
  const claimable = (quests?.quests ?? []).filter((q) => q.completed && !q.claimed).length;
  const locked = data.totalCount - data.earnedCount;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><Trophy className="h-3.5 w-3.5" /> Progress & rewards</>}
        title="Achievements"
        description="Your XP, level and badges."
        actions={
          <Link to="/app/practice">
            <Button size="sm" leftIcon={<Target className="h-4 w-4" />}>Earn XP</Button>
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Level card */}
        <Card className="relative overflow-hidden">
          <div className="absolute right-0 top-0 h-48 w-48 rounded-full bg-primary/10 blur-3xl" aria-hidden />
          <CardBody className="relative flex flex-col gap-5 pt-6 sm:flex-row sm:items-center">
            <Ring value={level.progressPercent} max={100} size={132} stroke={11} tone={level.isMaxLevel ? 'success' : 'brand'}>
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Level</span>
              <span className="font-display text-3xl font-extrabold text-foreground">{level.level}</span>
              <span className="text-[10px] font-semibold text-brand dark:text-primary">{level.name}</span>
            </Ring>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand dark:text-primary">Current level</p>
              <h2 className="mt-0.5 font-display text-2xl font-extrabold tracking-tight text-foreground">
                {level.name}
              </h2>
              <p className="mt-1 text-[12px] text-muted-foreground">
                {formatNumber(level.currentXP)} XP total
                {level.isMaxLevel ? ' · maximum level reached' : ` · ${formatNumber(level.xpToNextLevel)} XP to ${level.nextLevelName}`}
              </p>
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between text-[10.5px] text-muted-foreground">
                  <span>
                    {formatNumber(level.xpIntoLevel)} / {formatNumber(level.xpForLevel)} XP in this level
                  </span>
                  <span className="tabular-nums">{formatPercent(level.progressPercent, 0)}</span>
                </div>
                <ProgressBar value={level.progressPercent} barClassName="h-2" tone={level.isMaxLevel ? 'success' : 'brand'} />
              </div>
              {level.rewards.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Rewards</span>
                  {level.rewards.map((reward) => (
                    <Badge key={reward} tone="brand">{reward}</Badge>
                  ))}
                </div>
              ) : null}
            </div>
          </CardBody>
        </Card>

        {/* Daily quests */}
        <Card>
          <CardHeader
            title="Daily quests"
            description={quests ? `${quests.completedCount}/${quests.quests.length} complete today` : 'Reset every day at midnight IST'}
            icon={<Flame className="h-4 w-4" />}
            action={
              claimable > 0 ? (
                <Button size="sm" variant="success" loading={claiming} onClick={() => void claim()} leftIcon={<Sparkles className="h-3.5 w-3.5" />}>
                  Claim {claimable}
                </Button>
              ) : undefined
            }
          />
          <CardBody className="pt-2">
            {!quests || quests.quests.length === 0 ? (
              <p className="py-4 text-center text-[12px] text-muted-foreground">Quests are unavailable right now.</p>
            ) : (
              <ul className="divide-y divide-border">
                {quests.quests.map((quest) => (
                  <li key={quest.code} className="flex items-start gap-2.5 py-2.5">
                    <span
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                        quest.completed ? 'bg-success/12 text-success' : 'bg-secondary text-muted-foreground'
                      )}
                    >
                      <AchievementIcon icon={quest.icon} className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[12px] font-medium text-foreground">{quest.title}</p>
                        <span className="shrink-0 text-[10.5px] font-semibold tabular-nums text-muted-foreground">
                          {quest.current}/{quest.target} {quest.unit}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <ProgressBar value={quest.progressPercent} className="flex-1" barClassName="h-1" tone={quest.completed ? 'success' : 'brand'} />
                        {quest.claimed ? (
                          <span className="shrink-0 text-[9.5px] font-medium text-success">claimed</span>
                        ) : quest.completed ? (
                          <span className="shrink-0 text-[9.5px] font-medium text-warning">ready</span>
                        ) : (
                          <span className="shrink-0 text-[9.5px] text-muted-foreground">+{quest.xp} XP</span>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 border-t border-border pt-2 text-[10px] leading-4 text-muted-foreground">
              {quests ? `${quests.attemptsToday} attempts · ${quests.correctToday} correct · ${quests.studyMinutesToday} min studied today` : 'Quest progress is computed from your attempts.'}
            </p>
          </CardBody>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Badges earned" value={data.earnedCount} hint={`of ${data.totalCount} total`} icon={<Award className="h-5 w-5" />} tone="brand" />
        <StatCard label="Still locked" value={locked} hint="Keep solving to unlock" icon={<Lock className="h-5 w-5" />} tone="info" />
        <StatCard label="Total XP" value={formatNumber(level.currentXP)} hint={`Level ${level.level} · ${level.name}`} icon={<Zap className="h-5 w-5" />} tone="success" />
        <StatCard
          label="Next milestone"
          value={level.isMaxLevel ? 'Max' : formatNumber(level.xpToNextLevel)}
          hint={level.isMaxLevel ? 'Every level unlocked' : `XP to ${level.nextLevelName}`}
          icon={<Star className="h-5 w-5" />}
          tone="warning"
        />
      </div>

      {/* Levels roadmap */}
      <Card>
        <CardHeader
          title="Level roadmap"
          description="Ten levels, unlocked by XP"
          icon={<Medal className="h-4 w-4" />}
        />
        <CardBody className="pt-3">
          <details>
          <summary className="mb-3 cursor-pointer text-[12.5px] font-medium text-foreground">Show all levels</summary>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {data.levels.map((def) => {
              const reached = level.currentXP >= def.requiredXP;
              const isCurrent = def.level === level.level;
              return (
                <div
                  key={def.level}
                  className={cn(
                    'rounded-xl border p-2.5',
                    isCurrent
                      ? 'border-primary/50 bg-primary/8'
                      : reached
                        ? 'border-success/30 bg-success/5'
                        : 'border-border bg-surface/40'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className={cn('font-display text-lg font-bold', reached ? 'text-foreground' : 'text-muted-foreground')}>
                      {def.level}
                    </span>
                    {reached ? <CheckCircle2 className="h-4 w-4 text-success" /> : <Lock className="h-3.5 w-3.5 text-muted-foreground" />}
                  </div>
                  <p className="text-[11.5px] font-semibold text-foreground">{def.name}</p>
                  <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">{formatNumber(def.requiredXP)} XP</p>
                  {isCurrent ? <Badge tone="brand" className="mt-1.5">You are here</Badge> : null}
                </div>
              );
            })}
          </div>
          </details>
        </CardBody>
      </Card>

      {/* Badges */}
      <Card>
        <CardHeader
          title="Badge collection"
          description="Milestones you have unlocked"
          icon={<Award className="h-4 w-4" />}
        />
        <CardBody className="pt-3">
          <Tabs
            size="sm"
            className="mb-3"
            value={category}
            onChange={(value) => setCategory(value)}
            tabs={[
              { value: 'all', label: 'All', count: data.achievements.length },
              ...categories.map((cat) => ({
                value: cat,
                label: cat.charAt(0).toUpperCase() + cat.slice(1),
                count: data.achievements.filter((a) => a.category === cat).length
              }))
            ]}
          />
          {filtered.length === 0 ? (
            <EmptyState icon={<Award className="h-6 w-6" />} title="No badges in this category" description="Switch categories to see the rest of the collection." />
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((achievement) => {
                const pct = achievement.progress.target > 0 ? Math.min(100, (achievement.progress.current / achievement.progress.target) * 100) : 0;
                return (
                  <div
                    key={achievement.code}
                    className={cn(
                      'relative flex gap-3 rounded-xl border p-3 transition-colors',
                      achievement.unlocked ? 'border-primary/25 bg-primary/5' : 'border-border bg-surface/40'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                        achievement.unlocked ? 'bg-primary/15 text-brand dark:text-primary' : 'bg-secondary text-muted-foreground'
                      )}
                    >
                      {achievement.unlocked ? <AchievementIcon icon={achievement.icon} className="h-5 w-5" /> : <Lock className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-1.5">
                        <p className={cn('text-[12.5px] font-semibold', achievement.unlocked ? 'text-foreground' : 'text-muted-foreground')}>
                          {achievement.name}
                        </p>
                        {achievement.unlocked ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> : null}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-4 text-muted-foreground">{achievement.description}</p>
                      {achievement.unlocked ? (
                        <p className="mt-1 text-[9.5px] text-success">
                          Earned {achievement.earnedAt ? formatDateTime(achievement.earnedAt) : 'recently'}
                        </p>
                      ) : (
                        <div className="mt-1.5">
                          <div className="mb-0.5 flex items-center justify-between text-[9.5px] text-muted-foreground">
                            <span>
                              {achievement.progress.current}/{achievement.progress.target}
                            </span>
                            <span className="tabular-nums">{formatPercent(pct, 0)}</span>
                          </div>
                          <ProgressBar value={pct} barClassName="h-1" tone="info" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>

      <p className="pb-2 text-center text-[10.5px] text-muted-foreground">
        Achievements are re-evaluated from your stored attempts on every graded answer
        {quests ? ` · quest day ${quests.day}` : ''} · nothing here is a projected or simulated stat.
      </p>
    </div>
  );
}
