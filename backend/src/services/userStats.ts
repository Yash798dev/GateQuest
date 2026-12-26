import prisma from '../config/database';
import {
  ACHIEVEMENTS,
  checkAchievements,
  evaluateDailyQuests,
  getLevelForXP,
  getLevelProgress
} from './gamification';
import { istDayKey, startOfIstDayUtc, addDaysToKey } from '../utils/dates';

export interface AchievementStats {
  totalXP: number;
  currentLevel: number;
  currentStreak: number;
  longestStreak: number;
  questionsAnswered: number;
  questionsCorrect: number;
  consecutiveCorrect: number;
  bestConsecutiveCorrect: number;
  revisedQuestions: number;
  mockTestsTaken: number;
  completedPaperSessions: number;
  accuracy: number;
}

export async function computeAchievementStats(userId: string): Promise<AchievementStats> {
  const [progress, attempts, mistakes, sessions] = await Promise.all([
    prisma.userProgress.findUnique({ where: { userId } }),
    prisma.userQuestionAttempt.findMany({
      where: { userId, isSkipped: false },
      orderBy: { attemptedAt: 'desc' },
      select: {
        isCorrect: true,
        questionId: true,
        attemptedAt: true,
        question: { select: { sessionId: true } }
      }
    }),
    prisma.userMistake.findMany({ where: { userId }, select: { revisedAt: true } }),
    prisma.session.findMany({
      select: { id: true, _count: { select: { questions: true } } }
    })
  ]);

  let consecutiveCorrect = 0;
  for (const attempt of attempts) {
    if (attempt.isCorrect) consecutiveCorrect++;
    else break;
  }

  let bestConsecutiveCorrect = 0;
  let running = 0;
  for (let i = attempts.length - 1; i >= 0; i--) {
    if (attempts[i].isCorrect) {
      running++;
      bestConsecutiveCorrect = Math.max(bestConsecutiveCorrect, running);
    } else {
      running = 0;
    }
  }

  const answered = progress?.questionsAnswered ?? 0;
  const correct = progress?.questionsCorrect ?? 0;

  // A paper session counts as complete when every question in that session has
  // at least one recorded (non-skipped) attempt by the learner.
  const attemptedBySession = new Map<string, Set<string>>();
  for (const attempt of attempts) {
    const examSessionId = attempt.question?.sessionId;
    if (!examSessionId) continue;
    if (!attemptedBySession.has(examSessionId)) attemptedBySession.set(examSessionId, new Set());
    attemptedBySession.get(examSessionId)!.add(attempt.questionId);
  }
  let completedPaperSessions = 0;
  for (const session of sessions) {
    const attempted = attemptedBySession.get(session.id);
    if (attempted && session._count.questions > 0 && attempted.size >= session._count.questions) {
      completedPaperSessions++;
    }
  }

  return {
    totalXP: progress?.totalXp ?? 0,
    currentLevel: progress?.currentLevel ?? 1,
    currentStreak: progress?.currentStreak ?? 0,
    longestStreak: progress?.longestStreak ?? 0,
    questionsAnswered: answered,
    questionsCorrect: correct,
    consecutiveCorrect,
    bestConsecutiveCorrect,
    revisedQuestions: mistakes.filter(m => m.revisedAt).length,
    mockTestsTaken: progress?.mockTestsTaken ?? 0,
    completedPaperSessions,
    accuracy: answered > 0 ? Math.round((correct / answered) * 10000) / 100 : 0
  };
}

export async function getAchievementsForUser(userId: string, stats?: AchievementStats) {
  const resolvedStats = stats ?? (await computeAchievementStats(userId));
  const earned = await prisma.userAchievement.findMany({
    where: { userId },
    orderBy: { earnedAt: 'asc' }
  });
  const earnedByCode = new Map(earned.map(e => [e.achievementCode, e]));

  const achievements = ACHIEVEMENTS.map(def => {
    const record = earnedByCode.get(def.code);
    const unlocked = Boolean(record) || def.condition(resolvedStats);
    const progress = def.progress ? def.progress(resolvedStats) : { current: unlocked ? 1 : 0, target: 1 };
    return {
      code: def.code,
      name: def.name,
      description: def.description,
      icon: def.icon,
      category: def.category,
      unlocked,
      earnedAt: record?.earnedAt ?? null,
      progress: {
        current: unlocked ? Math.max(progress.current, progress.target) : progress.current,
        target: progress.target
      }
    };
  });

  return { achievements, earnedCount: achievements.filter(a => a.unlocked).length, totalCount: achievements.length };
}

/** Persists any newly satisfied achievements. Duplicate rewards are prevented by a unique constraint. */
export async function syncAchievements(userId: string, stats?: AchievementStats) {
  const resolvedStats = stats ?? (await computeAchievementStats(userId));
  const existing = await prisma.userAchievement.findMany({
    where: { userId },
    select: { achievementCode: true }
  });
  const existingCodes = new Set(existing.map(e => e.achievementCode));
  const newlySatisfied = checkAchievements(resolvedStats).filter(a => !existingCodes.has(a.code));

  const newlyUnlocked: Array<{ code: string; name: string; description: string; icon: string; category: string }> = [];
  for (const achievement of newlySatisfied) {
    try {
      await prisma.userAchievement.create({
        data: {
          userId,
          achievementCode: achievement.code,
          achievementName: achievement.name,
          achievementDescription: achievement.description
        }
      });
      newlyUnlocked.push({
        code: achievement.code,
        name: achievement.name,
        description: achievement.description,
        icon: achievement.icon,
        category: achievement.category
      });
    } catch (error: any) {
      // P2002 = unique constraint: already awarded in a concurrent request.
      if (error?.code !== 'P2002') throw error;
    }
  }
  return newlyUnlocked;
}

export async function computeDailyQuestStatus(userId: string) {
  const todayKey = istDayKey();
  const start = startOfIstDayUtc(todayKey);
  const end = startOfIstDayUtc(addDaysToKey(todayKey, 1));

  const [attempts, claims] = await Promise.all([
    prisma.userQuestionAttempt.findMany({
      where: { userId, isSkipped: false, attemptedAt: { gte: start, lt: end } },
      select: { id: true, isCorrect: true, sessionId: true, practiceMode: true, timeTakenSeconds: true }
    }),
    prisma.xpTransaction.findMany({
      where: { userId, dedupeKey: { startsWith: `quest:` } },
      select: { dedupeKey: true, amount: true }
    })
  ]);

  const total = attempts.length;
  const correct = attempts.filter(a => a.isCorrect).length;
  const sessionIds = new Set(attempts.map(a => a.sessionId).filter(Boolean));
  const revisionAttempts = attempts.filter(a => a.practiceMode === 'revision').length;
  const studySeconds = attempts.reduce((sum, a) => sum + (a.timeTakenSeconds ?? 0), 0);
  const accuracy = total > 0 ? (correct / total) * 100 : 0;

  const evaluated = evaluateDailyQuests({
    attempts: total,
    distinctSessions: sessionIds.size,
    revisionAttempts,
    accuracy,
    studySeconds
  });

  const claimedKeys = new Set(claims.map(c => c.dedupeKey));
  const quests = evaluated.map(q => ({
    ...q,
    claimed: claimedKeys.has(`quest:${q.code}:${todayKey}`),
    xpAwarded: claimedKeys.has(`quest:${q.code}:${todayKey}`) ? q.xp : 0
  }));

  return {
    day: todayKey,
    attemptsToday: total,
    correctToday: correct,
    studyMinutesToday: Math.floor(studySeconds / 60),
    quests,
    completedCount: quests.filter(q => q.completed).length
  };
}

/** Awards XP for any completed but unclaimed daily quests. Idempotent via dedupeKey. */
export async function awardDailyQuests(userId: string) {
  const status = await computeDailyQuestStatus(userId);
  let xpAwarded = 0;
  for (const quest of status.quests) {
    if (!quest.completed || quest.claimed) continue;
    try {
      await prisma.xpTransaction.create({
        data: {
          userId,
          amount: quest.xp,
          reason: `daily_quest:${quest.code}`,
          dedupeKey: `quest:${quest.code}:${status.day}`
        }
      });
      xpAwarded += quest.xp;
    } catch (error: any) {
      if (error?.code !== 'P2002') throw error;
    }
  }
  if (xpAwarded > 0) {
    const progress = await prisma.userProgress.findUnique({ where: { userId } });
    if (progress) {
      const newTotal = progress.totalXp + xpAwarded;
      await prisma.userProgress.update({
        where: { userId },
        data: { totalXp: newTotal, currentLevel: getLevelForXP(newTotal).level }
      });
    }
  }
  return { xpAwarded, status: await computeDailyQuestStatus(userId) };
}

export function serializeProgress(progress: any) {
  const totalXp = progress?.totalXp ?? 0;
  const level = getLevelProgress(totalXp);
  return {
    totalXP: totalXp,
    currentLevel: level.level,
    levelName: level.name,
    currentStreak: progress?.currentStreak ?? 0,
    longestStreak: progress?.longestStreak ?? 0,
    questionsAnswered: progress?.questionsAnswered ?? 0,
    questionsCorrect: progress?.questionsCorrect ?? 0,
    accuracy:
      (progress?.questionsAnswered ?? 0) > 0
        ? Math.round(((progress?.questionsCorrect ?? 0) / progress!.questionsAnswered) * 10000) / 100
        : 0,
    mockTestsTaken: progress?.mockTestsTaken ?? 0,
    level
  };
}
