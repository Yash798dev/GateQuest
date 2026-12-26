import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Crown,
  Flame,
  Medal,
  Trophy,
  Zap
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { LeaderboardEntry, LeaderboardResponse } from '../lib/types';
import { formatNumber, formatPercent, getInitials } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Tabs } from '../components/ui/Tabs';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { useAuthStore } from '../store/authStore';
import { cn } from '../utils/cn';

type Period = 'weekly' | 'monthly' | 'overall';

const PERIOD_TABS: Array<{ value: Period; label: string }> = [
  { value: 'weekly', label: 'This week' },
  { value: 'monthly', label: 'This month' },
  { value: 'overall', label: 'All time' }
];

function Avatar({ entry, size = 'md' }: { entry: LeaderboardEntry; size?: 'sm' | 'md' | 'lg' }) {
  const dims = size === 'lg' ? 'h-16 w-16 text-xl' : size === 'sm' ? 'h-8 w-8 text-[11px]' : 'h-10 w-10 text-sm';
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 font-bold text-brand ring-2 ring-card dark:text-primary',
        dims
      )}
    >
      {entry.avatarUrl ? (
        <img src={entry.avatarUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
      ) : (
        getInitials(entry.displayName)
      )}
    </span>
  );
}

function PodiumCard({ entry, place }: { entry: LeaderboardEntry; place: 1 | 2 | 3 }) {
  const config = {
    1: { ring: 'border-warning/50 bg-gradient-to-b from-warning/12 to-card', icon: Crown, tone: 'text-warning', badge: 'warning' as const, height: 'sm:pt-0' },
    2: { ring: 'border-border bg-gradient-to-b from-secondary/60 to-card', icon: Medal, tone: 'text-muted-foreground', badge: 'neutral' as const, height: 'sm:mt-5' },
    3: { ring: 'border-border bg-gradient-to-b from-info/10 to-card', icon: Award, tone: 'text-info', badge: 'info' as const, height: 'sm:mt-5' }
  }[place];
  const Icon = config.icon;
  return (
    <div className={cn('flex flex-col items-center rounded-2xl border p-4 text-center', config.ring, config.height)}>
      <div className="relative">
        <Avatar entry={entry} size={place === 1 ? 'lg' : 'md'} />
        <span
          className={cn(
            'absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-card text-[10px] font-bold',
            place === 1 ? 'bg-warning text-warning-foreground' : place === 2 ? 'bg-secondary text-foreground' : 'bg-info text-info-foreground'
          )}
        >
          {entry.rank}
        </span>
      </div>
      <Icon className={cn('mt-2 h-4 w-4', config.tone)} />
      <p className="mt-1 max-w-full truncate text-[13px] font-semibold text-foreground">{entry.displayName}</p>
      <p className="text-[10px] text-muted-foreground">
        Lv {entry.level} · {entry.levelName}
      </p>
      <p className="mt-1.5 font-display text-lg font-extrabold tabular-nums text-foreground">{formatNumber(entry.periodXP)}</p>
      <p className="text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground">XP this period</p>
      <div className="mt-2 flex items-center gap-1.5">
        <Badge tone={config.badge}>{formatPercent(entry.accuracy, 0)} accuracy</Badge>
        {entry.currentStreak > 0 ? (
          <Badge tone="warning" icon={<Flame className="h-2.5 w-2.5" />}>{entry.currentStreak}d</Badge>
        ) : null}
      </div>
    </div>
  );
}

function RankRow({ entry, isCurrentUser }: { entry: LeaderboardEntry; isCurrentUser: boolean }) {
  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors',
        isCurrentUser ? 'border border-primary/30 bg-primary/8' : 'hover:bg-surface/60'
      )}
    >
      <span className="w-7 shrink-0 text-center font-display text-[13px] font-bold tabular-nums text-muted-foreground">
        {entry.rank}
      </span>
      <Avatar entry={entry} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-[12.5px] font-semibold text-foreground">{entry.displayName}</p>
          {isCurrentUser ? <Badge tone="brand">You</Badge> : null}
        </div>
        <p className="truncate text-[10px] text-muted-foreground">
          Lv {entry.level} · {entry.levelName}
          {entry.targetDepartment ? ` · ${entry.targetDepartment}` : ''}
          {entry.achievementsEarned > 0 ? ` · ${entry.achievementsEarned} badges` : ''}
        </p>
      </div>
      <div className="hidden shrink-0 items-center gap-4 sm:flex">
        <div className="text-right">
          <p className="text-[11px] font-semibold tabular-nums text-foreground">{formatPercent(entry.accuracy, 0)}</p>
          <p className="text-[9px] text-muted-foreground">accuracy</p>
        </div>
        <div className="text-right">
          <p className="flex items-center justify-end gap-0.5 text-[11px] font-semibold tabular-nums text-warning">
            {entry.currentStreak > 0 ? <Flame className="h-2.5 w-2.5" /> : null}
            {entry.currentStreak}
          </p>
          <p className="text-[9px] text-muted-foreground">streak</p>
        </div>
        <div className="w-16 text-right">
          <p className="text-[11.5px] font-bold tabular-nums text-foreground">{formatNumber(entry.periodXP)}</p>
          <p className="text-[9px] text-muted-foreground">XP</p>
        </div>
      </div>
      <div className="shrink-0 text-right sm:hidden">
        <p className="text-[11.5px] font-bold tabular-nums text-foreground">{formatNumber(entry.periodXP)}</p>
        <p className="text-[9px] text-muted-foreground">XP</p>
      </div>
    </li>
  );
}

export default function Leaderboard() {
  const user = useAuthStore((s) => s.user);
  const [period, setPeriod] = useState<Period>('weekly');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextPeriod: Period) => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<LeaderboardResponse>(`/leaderboard?period=${nextPeriod}`);
      setData(result);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the leaderboard.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(period);
  }, [load, period]);

  const podium = (data?.leaderboard ?? []).slice(0, 3);
  const rest = (data?.leaderboard ?? []).slice(3);
  const currentRank = data?.currentUser?.rank ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><Trophy className="h-3.5 w-3.5" /> Standings</>}
        title="Leaderboard"
        description="Ranked by XP earned in the selected period."
        actions={
          <>
            <Link to="/app/practice">
              <Button size="sm" leftIcon={<Zap className="h-4 w-4" />}>Earn XP</Button>
            </Link>
          </>
        }
      />

      <Tabs
        value={period}
        onChange={(value) => setPeriod(value)}
        tabs={PERIOD_TABS.map((tab) => ({ value: tab.value, label: tab.label }))}
        className="w-full sm:w-auto"
      />

      {loading ? (
        <PageSkeleton />
      ) : error ? (
        <Card>
          <ErrorState message={error} onRetry={() => void load(period)} />
        </Card>
      ) : !data ? null : (
        <>
          {data.currentUser && currentRank ? (
            <div className="card flex flex-col gap-2 border-primary/25 bg-primary/5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-brand dark:text-primary">
                  <Zap className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[12.5px] font-semibold text-foreground">
                    You are ranked #{currentRank} of {data.totalRanked} {data.periodLabel.toLowerCase()}
                  </p>
                  <p className="text-[10.5px] text-muted-foreground">
                    {formatNumber(data.currentUser.periodXP)} XP this period · {formatNumber(data.currentUser.totalXP)} XP lifetime
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {data.leaderboard.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Trophy className="h-6 w-6" />}
                title="No one has earned XP in this window"
                description="Solve a question or complete a mock test to put the first real score on the board."
                action={<Link to="/app/practice"><Button size="sm">Start practising</Button></Link>}
              />
            </Card>
          ) : (
            <>
              {podium.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                  {podium[1] ? <PodiumCard entry={podium[1]} place={2} /> : <div className="hidden sm:block" />}
                  {podium[0] ? <PodiumCard entry={podium[0]} place={1} /> : null}
                  {podium[2] ? <PodiumCard entry={podium[2]} place={3} /> : <div className="hidden sm:block" />}
                </div>
              ) : null}

              {rest.length > 0 ? (
                <Card>
                  <CardHeader
                    title="Full standings"
                    description={data.periodLabel}
                    icon={<Medal className="h-4 w-4" />}
                  />
                  <CardBody className="pt-2">
                    <ul className="space-y-0.5">
                      {rest.map((entry) => (
                        <RankRow key={entry.userId} entry={entry} isCurrentUser={entry.userId === user?.id} />
                      ))}
                    </ul>
                  </CardBody>
                </Card>
              ) : null}
            </>
          )}

          <p className="text-center text-[11px] text-muted-foreground">A study-motivation ranking based on XP, not an official GATE rank.</p>
        </>
      )}
    </div>
  );
}
