import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Award,
  Brain,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Crosshair,
  Crown,
  Gift,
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
  Zap,
  type LucideIcon
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { Achievement, AchievementsResponse, QuestsResponse } from '../lib/types';
import { formatDateTime, formatNumber, formatPercent } from '../lib/format';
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

function Medallion({ icon, unlocked, size = 'md' }: { icon: string; unlocked: boolean; size?: 'md' | 'lg' }) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full border-2 transition-transform duration-500 group-hover:rotate-[360deg]',
        size === 'lg' ? 'h-16 w-16' : 'h-12 w-12',
        unlocked
          ? 'border-primary/70 bg-gradient-to-br from-primary to-primary/60 text-primary-foreground shadow-glow'
          : 'border-dashed border-border bg-secondary text-muted-foreground'
      )}
    >
      {unlocked ? (
        <AchievementIcon icon={icon} className={size === 'lg' ? 'h-7 w-7' : 'h-5 w-5'} />
      ) : (
        <Lock className="h-4 w-4" />
      )}
    </span>
  );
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

  const nextUp = data.achievements
    .filter((a) => !a.unlocked && a.progress.target > 0)
    .sort((a, b) => b.progress.current / b.progress.target - a.progress.current / a.progress.target)
    .slice(0, 3);
  const latest = data.achievements
    .filter((a) => a.unlocked)
    .sort((a, b) => new Date(b.earnedAt ?? 0).getTime() - new Date(a.earnedAt ?? 0).getTime())
    .slice(0, 8);
  const heroStats: Array<{ label: string; value: string | number; hint: string; icon: LucideIcon }> = [
    { label: 'Badges', value: data.earnedCount, hint: `of ${data.totalCount} · ${locked} locked`, icon: Award },
    { label: 'Total XP', value: formatNumber(level.currentXP), hint: `Level ${level.level}`, icon: Zap },
    {
      label: 'Next level',
      value: level.isMaxLevel ? 'Max' : formatNumber(level.xpToNextLevel),
      hint: level.isMaxLevel ? 'Every level unlocked' : `XP to ${level.nextLevelName}`,
      icon: Star
    }
  ];

  return (
    <div className="stagger space-y-5">
      {/* Trophy hall */}
      <section className="relative overflow-hidden rounded-3xl border border-primary/30 bg-card p-5 shadow-card dark:shadow-card-dark sm:p-7">
        <div className="glow-orb -right-12 -top-20 h-64 w-64 animate-float bg-primary/25" aria-hidden />
        <Trophy className="pointer-events-none absolute -bottom-6 right-4 h-44 w-44 text-primary/[0.07]" aria-hidden />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center">
          <motion.div initial={{ scale: 0.6, rotate: -25, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 150, damping: 14 }} className="shrink-0 self-center">
            <Ring value={level.progressPercent} max={100} size={156} stroke={12} tone={level.isMaxLevel ? 'success' : 'brand'}>
              <Crown className="h-5 w-5 text-brand dark:text-primary" />
              <span className="font-display text-4xl font-extrabold leading-none text-foreground">{level.level}</span>
              <span className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Level</span>
            </Ring>
          </motion.div>
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-brand dark:text-primary">
              <Trophy className="h-3.5 w-3.5" /> Achievements
            </span>
            <h1 className="gradient-text mt-2.5 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{level.name}</h1>
            <div className="mt-3 max-w-xl">
              <ProgressBar value={level.progressPercent} barClassName="h-2.5" tone={level.isMaxLevel ? 'success' : 'brand'} className="[&>div]:h-2.5" />
              <p className="mt-1.5 flex justify-between gap-2 text-[11.5px] text-muted-foreground">
                <span>{formatNumber(level.xpIntoLevel)} / {formatNumber(level.xpForLevel)} XP in this level</span>
                <span className="font-semibold tabular-nums text-foreground">{formatPercent(level.progressPercent, 0)}</span>
              </p>
            </div>
            {level.rewards.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Gift className="h-3.5 w-3.5 text-muted-foreground" />
                {level.rewards.map((reward) => (
                  <Badge key={reward} tone="brand">{reward}</Badge>
                ))}
              </div>
            ) : null}
            <Link to="/app/practice" className="mt-4 inline-block">
              <Button leftIcon={<Target className="h-4 w-4" />}>Earn XP</Button>
            </Link>
          </div>
          <dl className="grid grid-cols-3 gap-2.5 lg:grid-cols-1 lg:w-52">
            {heroStats.map((stat) => (
              <div key={stat.label} className="rounded-2xl border border-border bg-surface/60 px-3.5 py-3 backdrop-blur">
                <dt className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <stat.icon className="h-3.5 w-3.5 text-brand dark:text-primary" /> {stat.label}
                </dt>
                <dd className="mt-1 font-display text-2xl font-bold leading-tight text-foreground">{stat.value}</dd>
                <dd className="text-[10.5px] leading-4 text-muted-foreground">{stat.hint}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Trophy shelf: what was earned last */}
      {latest.length > 0 ? (
        <Card>
          <CardHeader title="Your trophy shelf" description="The badges you earned most recently" icon={<Sparkles className="h-4 w-4" />} />
          <CardBody className="pt-3">
            <ul className="flex gap-3 overflow-x-auto pb-1">
              {latest.map((achievement, i) => (
                <motion.li
                  key={achievement.code}
                  initial={{ opacity: 0, y: 24, rotate: -6 }}
                  animate={{ opacity: 1, y: 0, rotate: 0 }}
                  transition={{ delay: 0.15 + i * 0.07, type: 'spring', stiffness: 180, damping: 14 }}
                  whileHover={{ y: -5 }}
                  className="flex w-28 shrink-0 flex-col items-center text-center"
                  title={achievement.description}
                >
                  <Medallion icon={achievement.icon} unlocked size="lg" />
                  <span className="mt-2 text-[11.5px] font-semibold leading-4 text-foreground">{achievement.name}</span>
                </motion.li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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

        {/* Closest badges */}
        <Card>
          <CardHeader title="Almost there" description="The locked badges you are closest to" icon={<Crosshair className="h-4 w-4" />} />
          <CardBody className="space-y-2.5 pt-3">
            {nextUp.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-muted-foreground">Every badge is unlocked. Outstanding.</p>
            ) : (
              nextUp.map((achievement) => {
                const pct = Math.min(100, (achievement.progress.current / achievement.progress.target) * 100);
                return (
                  <div key={achievement.code} className="flex items-center gap-3 rounded-2xl border border-border bg-surface/40 p-3">
                    <Ring value={pct} max={100} size={52} stroke={5}>
                      <AchievementIcon icon={achievement.icon} className="h-4 w-4 text-brand dark:text-primary" />
                    </Ring>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-foreground">{achievement.name}</p>
                      <p className="line-clamp-2 text-[11px] leading-4 text-muted-foreground">{achievement.description}</p>
                    </div>
                    <span className="shrink-0 text-[11.5px] font-bold tabular-nums text-foreground">
                      {achievement.progress.current}/{achievement.progress.target}
                    </span>
                  </div>
                );
              })
            )}
          </CardBody>
        </Card>
      </div>

      {/* Levels roadmap */}
      <Card>
        <CardHeader title="Level roadmap" description="Ten levels, unlocked by XP" icon={<Medal className="h-4 w-4" />} />
        <CardBody className="pt-3">
          <ol className="flex gap-0 overflow-x-auto pb-2 pt-1">
            {data.levels.map((def, i) => {
              const reached = level.currentXP >= def.requiredXP;
              const isCurrent = def.level === level.level;
              return (
                <li key={def.level} className="relative flex min-w-[6.5rem] flex-1 flex-col items-center text-center" aria-current={isCurrent ? 'step' : undefined}>
                  {i > 0 ? (
                    <span className={cn('absolute right-1/2 top-5 h-1 w-full', reached ? 'bg-primary' : 'bg-secondary')} aria-hidden />
                  ) : null}
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: i * 0.06, type: 'spring', stiffness: 260, damping: 18 }}
                    className={cn(
                      'relative z-10 flex h-11 w-11 items-center justify-center rounded-full border-2 font-display text-[15px] font-bold',
                      reached ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground',
                      isCurrent && 'ring-4 ring-primary/30'
                    )}
                  >
                    {isCurrent ? <Crown className="h-5 w-5" /> : reached ? def.level : <Lock className="h-4 w-4" />}
                  </motion.span>
                  <span className={cn('mt-2 px-1 text-[11.5px] font-semibold leading-4', reached ? 'text-foreground' : 'text-muted-foreground')}>{def.name}</span>
                  <span className="text-[10px] tabular-nums text-muted-foreground">{formatNumber(def.requiredXP)} XP</span>
                </li>
              );
            })}
          </ol>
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
                      'group relative flex gap-3 overflow-hidden rounded-2xl border p-3 transition-all hover:-translate-y-1 hover:shadow-glow',
                      achievement.unlocked ? 'border-primary/35 bg-gradient-to-br from-primary/10 to-transparent' : 'border-border bg-surface/40'
                    )}
                  >
                    <Medallion icon={achievement.icon} unlocked={achievement.unlocked} />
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
