import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { getLevelProgress, LEVELS, LEVEL_NAMES } from '../services/gamification';
import { awardDailyQuests, computeDailyQuestStatus, getAchievementsForUser } from '../services/userStats';

export const getAchievements = async (req: AuthRequest, res: Response) => {
  try {
    const [result, progress] = await Promise.all([
      getAchievementsForUser(req.userId!),
      prisma.userProgress.findUnique({ where: { userId: req.userId! } })
    ]);
    return res.json({
      ...result,
      level: getLevelProgress(progress?.totalXp ?? 0),
      levels: LEVELS.map(l => ({ ...l, name: LEVEL_NAMES[l.level] }))
    });
  } catch (error) {
    console.error('Error fetching achievements:', error);
    return res.status(500).json({ error: 'Failed to fetch achievements' });
  }
};

export const getQuests = async (req: AuthRequest, res: Response) => {
  try {
    const [status, progress] = await Promise.all([
      computeDailyQuestStatus(req.userId!),
      prisma.userProgress.findUnique({ where: { userId: req.userId! } })
    ]);
    return res.json({
      ...status,
      level: getLevelProgress(progress?.totalXp ?? 0)
    });
  } catch (error) {
    console.error('Error fetching daily quests:', error);
    return res.status(500).json({ error: 'Failed to fetch daily quests' });
  }
};

/** Claims any completed-but-unclaimed quests. Idempotent via the XP ledger. */
export const claimQuests = async (req: AuthRequest, res: Response) => {
  try {
    const result = await awardDailyQuests(req.userId!);
    const progress = await prisma.userProgress.findUnique({ where: { userId: req.userId! } });
    return res.json({
      xpAwarded: result.xpAwarded,
      status: result.status,
      level: getLevelProgress(progress?.totalXp ?? 0)
    });
  } catch (error) {
    console.error('Error claiming daily quests:', error);
    return res.status(500).json({ error: 'Failed to claim daily quests' });
  }
};

export const getXpHistory = async (req: AuthRequest, res: Response) => {
  try {
    const take = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const [transactions, total] = await Promise.all([
      prisma.xpTransaction.findMany({
        where: { userId: req.userId! },
        orderBy: { createdAt: 'desc' },
        take
      }),
      prisma.xpTransaction.count({ where: { userId: req.userId! } })
    ]);
    return res.json({ transactions, total });
  } catch (error) {
    console.error('Error fetching XP history:', error);
    return res.status(500).json({ error: 'Failed to fetch XP history' });
  }
};
