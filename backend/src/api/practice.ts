import { Response } from 'express';
import { randomUUID } from 'crypto';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { canUse } from '../middleware/access';
import { departmentOf, inDepartment } from '../services/department';
import { FEATURE_KEYS } from '../services/access/featureRegistry';
import { acceptedAnswerList, evaluateAnswer, isEmptyAnswer } from '../services/evaluation';
import { calculateXP, getLevelForXP, getLevelProgress } from '../services/gamification';
import {
  awardDailyQuests,
  computeAchievementStats,
  syncAchievements
} from '../services/userStats';
import {
  buildQuestionFilters,
  extractKeys,
  getLatestAttemptsByQuestion,
  getQuestionStates,
  questionListInclude,
  sanitizeQuestion
} from '../services/questionService';
import { dayDiffKeys, istDayKey } from '../utils/dates';

const MAX_PRACTICE_QUESTIONS = 65;

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const startPracticeSession = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const mode = String(req.body.mode || 'custom');
    const filters: Record<string, any> = req.body.filters || {};
    const requestedCount = Math.min(Math.max(Number(filters.count) || (mode === 'pyq' ? MAX_PRACTICE_QUESTIONS : 20), 1), MAX_PRACTICE_QUESTIONS);

    const department = departmentOf(req);
    const scope = inDepartment(department);

    let questions: any[] = [];
    let emptyReason: string | null = null;

    if (mode === 'weak') {
      const attempts = await prisma.userQuestionAttempt.findMany({
        where: { userId, isSkipped: false, question: scope },
        select: { isCorrect: true, question: { select: { topicId: true, subjectId: true } } }
      });
      const byTopic = new Map<string, { total: number; correct: number }>();
      for (const attempt of attempts) {
        const topicId = attempt.question.topicId;
        if (!byTopic.has(topicId)) byTopic.set(topicId, { total: 0, correct: 0 });
        const row = byTopic.get(topicId)!;
        row.total += 1;
        if (attempt.isCorrect) row.correct += 1;
      }
      const weakTopicIds = Array.from(byTopic.entries())
        .filter(([, stat]) => stat.total >= 2 && stat.correct / stat.total < 0.7)
        .sort((a, b) => a[1].correct / a[1].total - b[1].correct / b[1].total)
        .slice(0, 8)
        .map(([topicId]) => topicId);

      if (weakTopicIds.length === 0) {
        emptyReason = attempts.length === 0
          ? 'Weak-area practice needs some attempt history first. Solve a few questions in a subject or custom set and we will identify your low-accuracy topics here.'
          : 'No weak areas detected yet — every topic with at least two attempts is at 70% accuracy or above. Keep the momentum going!';
      } else {
        const candidates = await prisma.question.findMany({
          where: { topicId: { in: weakTopicIds }, ...scope },
          include: questionListInclude
        });
        const latest = await getLatestAttemptsByQuestion(userId, department);
        const priority = (q: any) => {
          const latestAttempt = latest.get(q.id);
          if (latestAttempt && !latestAttempt.isCorrect) return 0;
          if (!latestAttempt) return 1;
          return 2;
        };
        const weakSet = new Set(weakTopicIds);
        void weakSet;
        questions = shuffle(candidates)
          .sort((a, b) => priority(a) - priority(b))
          .slice(0, requestedCount);
      }
    } else if (mode === 'revision') {
      const revisionType = String(filters.revisionType || 'incorrect');
      const ids: string[] = [];

      if (revisionType === 'incorrect' || revisionType === 'all') {
        const mistakes = await prisma.userMistake.findMany({
          where: { userId, revisedAt: null },
          orderBy: { lastWrongAt: 'desc' }
        });
        ids.push(...mistakes.map(m => m.questionId));
      }
      if (revisionType === 'bookmarked' || revisionType === 'all') {
        const bookmarks = await prisma.userBookmark.findMany({
          where: { userId },
          orderBy: { bookmarkedAt: 'desc' }
        });
        ids.push(...bookmarks.map(b => b.questionId));
      }
      if (revisionType === 'skipped' || revisionType === 'all') {
        const [skipped, answered] = await Promise.all([
          prisma.userQuestionAttempt.findMany({
            where: { userId, isSkipped: true },
            orderBy: { attemptedAt: 'desc' },
            select: { questionId: true }
          }),
          prisma.userQuestionAttempt.findMany({
            where: { userId, isSkipped: false },
            select: { questionId: true }
          })
        ]);
        const answeredIds = new Set(answered.map(a => a.questionId));
        ids.push(...skipped.map(s => s.questionId).filter(id => !answeredIds.has(id)));
      }

      // Bookmarks and mistakes are not tied to a department, so filter before applying the cap.
      const wanted = Array.from(new Set(ids.filter(id => !filters.questionIds?.length || filters.questionIds.includes(id))));
      const own = await prisma.question.findMany({ where: { id: { in: wanted }, ...scope }, select: { id: true } });
      const ownIds = new Set(own.map(q => q.id));
      const uniqueIds = wanted.filter(id => ownIds.has(id)).slice(0, 100);
      if (uniqueIds.length === 0) {
        emptyReason =
          revisionType === 'bookmarked'
            ? 'You have no bookmarked questions yet. Bookmark questions while practicing to build a revision list.'
            : revisionType === 'skipped'
              ? 'No skipped questions waiting for you. Anything you skip during practice will appear here.'
              : 'Nothing queued for revision yet. Questions you answer incorrectly are collected in your mistake book automatically.';
      } else {
        const rows = await prisma.question.findMany({
          where: { id: { in: uniqueIds } },
          include: questionListInclude
        });
        const map = new Map(rows.map(r => [r.id, r]));
        const ordered = uniqueIds.map(id => map.get(id)).filter(Boolean) as any[];
        questions = revisionType === 'all' ? ordered.slice(0, requestedCount) : shuffle(ordered).slice(0, requestedCount);
      }
    } else {
      const and: any[] = [...buildQuestionFilters(filters, department).AND];

      if (filters.unattemptedOnly || filters.newOnly) {
        const attempted = await prisma.userQuestionAttempt.findMany({
          where: { userId, isSkipped: false },
          select: { questionId: true },
          distinct: ['questionId']
        });
        and.push({ id: { notIn: attempted.map(a => a.questionId) } });
      }

      // Custom mode: exclude questions already mastered when requested.
      if (filters.excludeCorrect) {
        const correct = await prisma.userQuestionAttempt.findMany({
          where: { userId, isCorrect: true, isSkipped: false },
          select: { questionId: true },
          distinct: ['questionId']
        });
        and.push({ id: { notIn: correct.map(a => a.questionId) } });
      }

      const where = { AND: and };
      const rows = await prisma.question.findMany({
        where,
        include: questionListInclude,
        orderBy: [
          { session: { paper: { exam: { year: 'desc' } } } },
          { session: { paper: { paperCode: 'asc' } } },
          { session: { sessionNumber: 'asc' } },
          { questionNumber: 'asc' }
        ]
      });

      if (rows.length === 0) {
        emptyReason = 'No questions match this selection. Try widening your filters.';
      } else {
        const ordered = mode === 'pyq' || filters.shuffle === false ? rows : shuffle(rows);
        questions = ordered.slice(0, requestedCount);
      }
    }

    const states = await getQuestionStates(userId, questions.map(q => q.id));
    const payload = questions.map(q => ({
      ...sanitizeQuestion(q),
      userState: states[q.id] ?? null
    }));

    return res.json({
      sessionId: randomUUID(),
      mode,
      filters,
      questions: payload,
      total: payload.length,
      reason: emptyReason
    });
  } catch (error) {
    console.error('Error starting practice session:', error);
    return res.status(500).json({ error: 'Failed to start practice session' });
  }
};

export const submitPracticeAnswer = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const {
      questionId,
      answer,
      timeTakenSeconds,
      practiceMode = 'custom',
      sessionId,
      skip = false
    } = req.body || {};

    if (!questionId) return res.status(400).json({ error: 'questionId is required' });

    const question = await prisma.question.findFirst({
      where: { id: String(questionId), ...inDepartment(departmentOf(req)) },
      include: {
        answerKeys: true,
        options: true,
        explanation: true,
        optionExplanations: true
      }
    });
    if (!question) return res.status(404).json({ error: 'Question not found' });

    const now = new Date();
    const timeTaken =
      timeTakenSeconds === undefined || timeTakenSeconds === null
        ? null
        : Math.max(0, Math.min(3600, Math.round(Number(timeTakenSeconds) || 0)));
    const modeLabel = String(practiceMode).slice(0, 40);

    if (skip) {
      await prisma.userQuestionAttempt.create({
        data: {
          userId,
          questionId: question.id,
          userAnswer: null,
          isCorrect: false,
          isSkipped: true,
          marksObtained: 0,
          xpEarned: 0,
          sessionId: sessionId ? String(sessionId) : null,
          practiceMode: modeLabel,
          attemptedAt: now
        }
      });
      return res.json({ skipped: true, questionId: question.id, saved: true });
    }

    if (isEmptyAnswer(answer)) {
      return res.status(400).json({ error: 'Choose an option or enter a numeric answer before submitting.' });
    }
    if (question.answerKeys.length === 0) {
      return res.status(409).json({ error: 'The source answer key for this question is unavailable. No result was recorded.' });
    }

    const keys = extractKeys(question.answerKeys);
    const result = evaluateAnswer({
      type: question.type,
      marks: question.marks,
      answer,
      correctAnswers: keys.correctAnswers,
      alternateAnswers: keys.alternateAnswers,
      verificationStatus: keys.verificationStatus
    });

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
      const diff = dayDiffKeys(istDayKey(lastAttempt.attemptedAt), istDayKey(now));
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
          sessionId: sessionId ? String(sessionId) : null,
          practiceMode: modeLabel,
          attemptedAt: now
        }
      });

      if (result.isCorrect) {
        if (mistakeWasUnrevised && existingMistake) {
          await tx.userMistake.update({
            where: { id: existingMistake.id },
            data: { revisedAt: now }
          });
        }
      } else {
        await tx.userMistake.upsert({
          where: { userId_questionId: { userId, questionId: question.id } },
          update: { wrongCount: { increment: 1 }, lastWrongAt: now, revisedAt: null },
          create: { userId, questionId: question.id, wrongCount: 1, lastWrongAt: now, revisedAt: null }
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

    const stats = await computeAchievementStats(userId);
    const newlyUnlocked = await syncAchievements(userId, stats);
    const questResult = await awardDailyQuests(userId);
    const finalProgress = await prisma.userProgress.findUnique({ where: { userId } });
    const levelAfter = getLevelProgress(finalProgress?.totalXp ?? newTotalXp);
    const levelUp =
      levelAfter.level > levelBefore
        ? { from: levelBefore, to: levelAfter.level, name: levelAfter.name }
        : null;

    // Premium content is removed on the server: the answer is graded and saved for everyone,
    // but explanations are only returned when entitlement allows it.
    const [canExplain, canSeeWrongOptions] = await Promise.all([
      canUse(req, FEATURE_KEYS.EXPLANATION_VIEW),
      canUse(req, FEATURE_KEYS.INCORRECT_OPTIONS_VIEW)
    ]);
    const whyOthersAreWrong = canSeeWrongOptions
      ? question.optionExplanations.reduce((acc: Record<string, string>, oe) => {
          acc[oe.optionLabel] = oe.explanationText;
          return acc;
        }, {})
      : {};

    return res.json({
      questionId: question.id,
      saved: true,
      isCorrect: result.isCorrect,
      status: result.status,
      marksObtained: result.marksObtained,
      xpEarned,
      firstSolve,
      totalXp: finalProgress?.totalXp ?? newTotalXp,
      level: levelAfter,
      levelUp,
      streak: finalProgress?.currentStreak ?? newStreak,
      correctAnswers: keys.correctAnswers,
      acceptedAnswers: acceptedAnswerList(keys.correctAnswers, keys.alternateAnswers),
      mta: result.mta,
      verificationStatus: keys.statuses,
      verificationNote: result.verificationNote,
      explanation: canExplain ? question.explanation?.explanationText ?? null : null,
      whyOthersAreWrong,
      optionExplanations: canSeeWrongOptions
        ? question.optionExplanations.map(oe => ({ optionLabel: oe.optionLabel, explanationText: oe.explanationText }))
        : [],
      locked: {
        explanation: !canExplain && Boolean(question.explanation),
        incorrectOptions: !canSeeWrongOptions && question.optionExplanations.length > 0
      },
      mistakeRevised: Boolean(result.isCorrect && mistakeWasUnrevised),
      newlyUnlocked,
      dailyXpAwarded: questResult.xpAwarded,
      dailyQuests: questResult.status.quests
    });
  } catch (error) {
    console.error('Error submitting practice answer:', error);
    return res.status(500).json({ error: 'Failed to submit answer' });
  }
};
