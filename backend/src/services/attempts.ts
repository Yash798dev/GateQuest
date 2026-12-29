import { Difficulty } from '@prisma/client';
import prisma from '../config/database';
import { calculateXP, getLevelForXP } from './gamification';
import { EvalResult } from './evaluation';
import { dayDiffKeys, istDayKey } from '../utils/dates';

/**
 * Saves one graded answer and everything that follows from it: XP, streak, level, mistake book.
 * Practice and the daily challenge both use this, so an answer counts the same wherever it is given.
 */
export async function recordAttempt(input: {
  userId: string;
  question: { id: string; difficulty: Difficulty; marks: number };
  answer: unknown;
  result: EvalResult;
  timeTaken: number | null;
  sessionId: string | null;
  practiceMode: string;
  at: Date;
}) {
  const { userId, question, answer, result, timeTaken, sessionId, practiceMode, at } = input;

  const [priorCorrect, lastAttempt, progress, existingMistake] = await Promise.all([
    prisma.userQuestionAttempt.findFirst({
      where: { userId, questionId: question.id, isCorrect: true, isSkipped: false },
      select: { id: true }
    }),
    prisma.userQuestionAttempt.findFirst({
      where: { userId, isSkipped: false },
      orderBy: { attemptedAt: 'desc' },
      select: { attemptedAt: true }
    }),
    prisma.userProgress.findUnique({ where: { userId } }),
    prisma.userMistake.findUnique({ where: { userId_questionId: { userId, questionId: question.id } } })
  ]);

  const firstSolve = Boolean(result.isCorrect && !priorCorrect);
  const xpEarned = firstSolve
    ? calculateXP({
        isCorrect: true,
        difficulty: question.difficulty as 'Easy' | 'Medium' | 'Hard',
        marks: question.marks,
        timeTaken: timeTaken ?? undefined
      })
    : 0;

  // Streak is evaluated on IST calendar days anchored by the previous recorded attempt.
  let newStreak = progress?.currentStreak ?? 0;
  if (!lastAttempt) {
    newStreak = 1;
  } else {
    const diff = dayDiffKeys(istDayKey(lastAttempt.attemptedAt), istDayKey(at));
    if (diff <= 0) newStreak = Math.max(1, newStreak);
    else if (diff === 1) newStreak = newStreak + 1;
    else newStreak = 1;
  }

  const levelBefore = progress?.currentLevel ?? 1;
  const totalXpBefore = progress?.totalXp ?? 0;
  const newTotalXp = totalXpBefore + xpEarned;
  const newLevel = getLevelForXP(newTotalXp).level;
  const longestStreak = Math.max(progress?.longestStreak ?? 0, newStreak);
  const mistakeWasUnrevised = Boolean(existingMistake && !existingMistake.revisedAt);

  await prisma.$transaction(async tx => {
    await tx.userQuestionAttempt.create({
      data: {
        userId,
        questionId: question.id,
        userAnswer: Array.isArray(answer) ? answer.join(',') : String(answer),
        isCorrect: result.isCorrect,
        isSkipped: false,
        marksObtained: result.marksObtained,
        verificationNote: result.verificationNote,
        timeTakenSeconds: timeTaken,
        xpEarned,
        sessionId,
        practiceMode,
        attemptedAt: at
      }
    });

    if (result.isCorrect) {
      if (mistakeWasUnrevised && existingMistake) {
        await tx.userMistake.update({
          where: { id: existingMistake.id },
          data: { revisedAt: at }
        });
      }
    } else {
      await tx.userMistake.upsert({
        where: { userId_questionId: { userId, questionId: question.id } },
        update: { wrongCount: { increment: 1 }, lastWrongAt: at, revisedAt: null },
        create: { userId, questionId: question.id, wrongCount: 1, lastWrongAt: at, revisedAt: null }
      });
    }

    await tx.userProgress.upsert({
      where: { userId },
      update: {
        questionsAnswered: { increment: 1 },
        ...(result.isCorrect ? { questionsCorrect: { increment: 1 } } : {}),
        totalXp: newTotalXp,
        currentLevel: newLevel,
        currentStreak: newStreak,
        longestStreak
      },
      create: {
        userId,
        questionsAnswered: 1,
        questionsCorrect: result.isCorrect ? 1 : 0,
        totalXp: newTotalXp,
        currentLevel: newLevel,
        currentStreak: newStreak,
        longestStreak
      }
    });

    if (xpEarned > 0) {
      await tx.xpTransaction.create({
        data: {
          userId,
          amount: xpEarned,
          reason: 'first_correct_solve',
          questionId: question.id
        }
      });
    }
  });

  return { xpEarned, firstSolve, levelBefore, newTotalXp, newStreak, newLevel, mistakeWasUnrevised };
}
