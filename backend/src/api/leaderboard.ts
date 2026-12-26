import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { getLevelProgress } from '../services/gamification';

type Period = 'weekly' | 'monthly' | 'overall';

const PERIOD_DAYS: Record<Period, number | null> = {
  weekly: 7,
  monthly: 30,
  overall: null
};

/**
 * Leaderboard built only from real XP ledger transactions.
 * - overall: all-time XP ledger + progress totals
 * - weekly / monthly: XP awarded in the trailing 7 / 30 days
 * Inactive or unverified accounts are excluded.
 */
export const getLeaderboard = async (req: AuthRequest, res: Response) => {
  try {
    const rawPeriod = String(req.query.period || 'overall').toLowerCase();
    const period: Period = rawPeriod === 'weekly' || rawPeriod === 'monthly' ? rawPeriod : 'overall';
    const days = PERIOD_DAYS[period];
    const since = days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null;

    const activeUsers = await prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        displayName: true,
        fullName: true,
        avatarUrl: true,
        targetDepartment: true,
        targetExamYear: true
      }
    });
    const activeById = new Map(activeUsers.map(u => [u.id, u]));

    let scored: Array<{ userId: string; periodXP: number }> = [];

    if (since) {
      const grouped = await prisma.xpTransaction.groupBy({
        by: ['userId'],
        where: { createdAt: { gte: since }, amount: { gt: 0 } },
        _sum: { amount: true }
      });
      scored = grouped
        .filter(g => activeById.has(g.userId))
        .map(g => ({ userId: g.userId, periodXP: g._sum.amount ?? 0 }))
        .filter(g => g.periodXP > 0);
    } else {
      const progressRows = await prisma.userProgress.findMany({
        where: { userId: { in: Array.from(activeById.keys()) } },
        select: { userId: true, totalXp: true }
      });
      scored = progressRows.map(p => ({ userId: p.userId, periodXP: p.totalXp }));
    }

    scored.sort((a, b) => b.periodXP - a.periodXP);

    const userIds = scored.map(s => s.userId);
    const [progressRows, achievementCounts] = await Promise.all([
      prisma.userProgress.findMany({ where: { userId: { in: userIds } } }),
      prisma.userAchievement.groupBy({
        by: ['userId'],
        where: { userId: { in: userIds } },
        _count: { _all: true }
      })
    ]);
    const progressById = new Map(progressRows.map(p => [p.userId, p]));
    const achievementCountByUser = new Map(achievementCounts.map(a => [a.userId, a._count._all]));

    const ranked = scored.slice(0, 100).map((entry, index) => {
      const user = activeById.get(entry.userId)!;
      const progress = progressById.get(entry.userId);
      const answered = progress?.questionsAnswered ?? 0;
      const correct = progress?.questionsCorrect ?? 0;
      const level = getLevelProgress(progress?.totalXp ?? 0);
      return {
        rank: index + 1,
        userId: user.id,
        displayName: user.displayName || user.fullName,
        avatarUrl: user.avatarUrl,
        targetDepartment: user.targetDepartment,
        targetExamYear: user.targetExamYear,
        periodXP: entry.periodXP,
        totalXP: progress?.totalXp ?? 0,
        level: level.level,
        levelName: level.name,
        currentLevel: progress?.currentLevel ?? 1,
        currentStreak: progress?.currentStreak ?? 0,
        questionsAnswered: answered,
        questionsCorrect: correct,
        accuracy: answered > 0 ? Math.round((correct / answered) * 10000) / 100 : 0,
        achievementsEarned: achievementCountByUser.get(entry.userId) ?? 0
      };
    });

    // Real rank for the requesting user, even when outside the top 100.
    let currentUser: any = null;
    if (req.userId && activeById.has(req.userId)) {
      const index = scored.findIndex(s => s.userId === req.userId);
      if (index >= 0) {
        const progress = progressById.get(req.userId) ?? (await prisma.userProgress.findUnique({ where: { userId: req.userId } }));
        const level = getLevelProgress(progress?.totalXp ?? 0);
        currentUser = {
          rank: index + 1,
          periodXP: scored[index].periodXP,
          totalXP: progress?.totalXp ?? 0,
          inTop100: index < 100,
          level: level.level,
          levelName: level.name
        };
      } else {
        currentUser = { rank: null, periodXP: 0, totalXP: 0, inTop100: false };
      }
    }

    return res.json({
      period,
      periodLabel: period === 'weekly' ? 'Last 7 days' : period === 'monthly' ? 'Last 30 days' : 'All time',
      since: since ? since.toISOString() : null,
      totalRanked: scored.length,
      leaderboard: ranked,
      currentUser
    });
  } catch (error) {
    console.error('Error fetching leaderboard:', error);
    return res.status(500).json({ error: 'Failed to fetch leaderboard' });
  }
};
