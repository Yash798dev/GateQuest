import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { canUse } from '../middleware/access';
import { DepartmentCode, departmentOf, inDepartment } from '../services/department';
import { FEATURE_KEYS } from '../services/access/featureRegistry';
import { acceptedAnswerList, evaluateAnswer } from '../services/evaluation';
import { calculateXP, getLevelForXP, getLevelProgress } from '../services/gamification';
import { awardDailyQuests, computeAchievementStats, syncAchievements } from '../services/userStats';
import {
  buildQuestionFilters,
  extractKeys,
  questionDetailInclude,
  questionListInclude,
  sanitizeQuestion
} from '../services/questionService';
import { dayDiffKeys, istDayKey } from '../utils/dates';

const MOCK_COMPLETION_XP = 25;
const MAX_MOCK_QUESTIONS = 65;

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function parseStoredAnswer(raw: string | null, type: string): any {
  if (raw === null || raw === undefined || raw.trim() === '') return null;
  if (type === 'MSQ') return raw.split(',').map(s => s.trim()).filter(Boolean);
  return raw;
}

function sessionMeta(test: any) {
  if (!test.session?.paper?.exam) return null;
  return {
    id: test.session.id,
    sessionNumber: test.session.sessionNumber,
    paperCode: test.session.paper.paperCode,
    paperName: test.session.paper.paperName,
    year: test.session.paper.exam.year,
    departmentCode: test.session.paper.exam.departmentCode
  };
}

function summarizeTest(test: any) {
  const answers = test.answers ?? [];
  const answered = answers.filter((a: any) => a.userAnswer !== null && a.userAnswer !== '');
  const correctCount = answered.filter((a: any) => a.isCorrect === true).length;
  const incorrectCount = answered.filter((a: any) => a.isCorrect === false).length;
  return {
    id: test.id,
    testName: test.testName,
    status: test.status,
    totalQuestions: test.totalQuestions,
    totalMarks: test.totalMarks,
    marksObtained: test.marksObtained,
    durationMinutes: test.durationMinutes,
    startedAt: test.startedAt,
    submittedAt: test.submittedAt,
    sessionId: test.sessionId,
    session: sessionMeta(test),
    isOfficial: Boolean(test.sessionId),
    answeredCount: answered.length,
    correctCount,
    incorrectCount,
    unattemptedCount: test.totalQuestions - answered.length,
    accuracy: answered.length > 0 ? Math.round((correctCount / answered.length) * 10000) / 100 : 0,
    markedForReviewCount: answers.filter((a: any) => a.isMarkedForReview).length
  };
}

export const listMockTests = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const tests = await prisma.mockTest.findMany({
      where: { userId, ...testScope(departmentOf(req)) },
      include: {
        answers: { select: { userAnswer: true, isCorrect: true, isMarkedForReview: true } },
        session: { include: { paper: { include: { exam: true } } } }
      },
      orderBy: { startedAt: 'desc' }
    });
    return res.json({ mockTests: tests.map(summarizeTest) });
  } catch (error) {
    console.error('Error listing mock tests:', error);
    return res.status(500).json({ error: 'Failed to load mock tests' });
  }
};

export const createMockTest = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { sessionId, testName, count, durationMinutes, filters } = req.body || {};

    let questions: any[] = [];
    let resolvedDuration = 180;
    let resolvedName = 'Custom Mock Test';
    let resolvedSessionId: string | null = null;

    if (sessionId) {
      const session = await prisma.session.findFirst({
        where: { id: String(sessionId), paper: { exam: { departmentCode: departmentOf(req) } } },
        include: {
          paper: { include: { exam: true } },
          questions: { include: questionListInclude, orderBy: { questionNumber: 'asc' } }
        }
      });
      if (!session) return res.status(404).json({ error: 'Paper session not found' });
      if (session.questions.length === 0) return res.status(400).json({ error: 'This session has no questions' });
      questions = session.questions;
      resolvedDuration = session.paper.durationMinutes || 180;
      resolvedName = testName || `${session.paper.exam.year} ${session.paper.paperCode} · Session ${session.sessionNumber} · Full Paper`;
      resolvedSessionId = session.id;
    } else {
      const requestedCount = Math.min(Math.max(Number(count) || 20, 5), MAX_MOCK_QUESTIONS);
      const where = buildQuestionFilters(filters || {}, departmentOf(req));
      const pool = await prisma.question.findMany({ where, include: questionListInclude });
      if (pool.length === 0) {
        return res.status(400).json({ error: 'No questions match the selected mock-test configuration' });
      }
      questions = shuffle(pool).slice(0, Math.min(requestedCount, pool.length));
      const mins = Number(durationMinutes) || Math.max(15, questions.length * 2);
      resolvedDuration = Math.min(240, Math.max(5, Math.round(mins)));
      resolvedName = (typeof testName === 'string' && testName.trim().slice(0, 120)) || `Custom Mock · ${questions.length} questions`;
    }

    const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0);

    const test = await prisma.mockTest.create({
      data: {
        userId,
        sessionId: resolvedSessionId,
        testName: resolvedName,
        totalQuestions: questions.length,
        totalMarks,
        durationMinutes: resolvedDuration,
        status: 'in_progress',
        answers: {
          create: questions.map((q, index) => ({
            questionId: q.id,
            orderIndex: index
          }))
        }
      },
      include: {
        answers: { include: { question: { include: questionListInclude } }, orderBy: { orderIndex: 'asc' } },
        session: { include: { paper: { include: { exam: true } } } }
      }
    });

    return res.status(201).json({
      id: test.id,
      testName: test.testName,
      status: test.status,
      totalQuestions: test.totalQuestions,
      totalMarks: test.totalMarks,
      durationMinutes: test.durationMinutes,
      startedAt: test.startedAt,
      sessionId: test.sessionId,
      session: sessionMeta(test),
      isOfficial: Boolean(test.sessionId),
      questions: test.answers
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map(a => ({
          ...sanitizeQuestion(a.question),
          orderIndex: a.orderIndex,
          userAnswer: a.userAnswer,
          isMarkedForReview: a.isMarkedForReview,
          timeTakenSeconds: a.timeTakenSeconds
        }))
    });
  } catch (error) {
    console.error('Error creating mock test:', error);
    return res.status(500).json({ error: 'Failed to create mock test' });
  }
};

/** A mock test belongs to the department its questions came from. */
const testScope = (department: DepartmentCode) => ({ answers: { some: { question: inDepartment(department) } } });

async function loadOwnedTest(userId: string, id: string, department: DepartmentCode) {
  return prisma.mockTest.findFirst({
    where: { id, userId, ...testScope(department) },
    include: {
      answers: {
        include: { question: { include: questionListInclude } },
        orderBy: { orderIndex: 'asc' }
      },
      session: { include: { paper: { include: { exam: true } } } }
    }
  });
}

export const getMockTest = async (req: AuthRequest, res: Response) => {
  try {
    const test = await loadOwnedTest(req.userId!, req.params.id, departmentOf(req));
    if (!test) return res.status(404).json({ error: 'Mock test not found' });

    const now = Date.now();
    const endsAt = new Date(test.startedAt).getTime() + test.durationMinutes * 60 * 1000;
    return res.json({
      id: test.id,
      testName: test.testName,
      status: test.status,
      totalQuestions: test.totalQuestions,
      totalMarks: test.totalMarks,
      marksObtained: test.marksObtained,
      durationMinutes: test.durationMinutes,
      startedAt: test.startedAt,
      submittedAt: test.submittedAt,
      sessionId: test.sessionId,
      session: sessionMeta(test),
      isOfficial: Boolean(test.sessionId),
      endsAt: new Date(endsAt).toISOString(),
      secondsRemaining: Math.max(0, Math.floor((endsAt - now) / 1000)),
      questions: test.answers.map(a => ({
        ...sanitizeQuestion(a.question),
        orderIndex: a.orderIndex,
        userAnswer: a.userAnswer,
        isMarkedForReview: a.isMarkedForReview,
        timeTakenSeconds: a.timeTakenSeconds,
        isCorrect: test.status === 'submitted' ? a.isCorrect : undefined,
        marksObtained: test.status === 'submitted' ? a.marksObtained : undefined
      }))
    });
  } catch (error) {
    console.error('Error fetching mock test:', error);
    return res.status(500).json({ error: 'Failed to load mock test' });
  }
};

export const saveMockAnswer = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const { questionId, answer, isMarkedForReview, timeTakenSeconds } = req.body || {};
    if (!questionId) return res.status(400).json({ error: 'questionId is required' });

    const test = await prisma.mockTest.findFirst({ where: { id, userId, ...testScope(departmentOf(req)) } });
    if (!test) return res.status(404).json({ error: 'Mock test not found' });
    if (test.status !== 'in_progress') return res.status(409).json({ error: 'This mock test has already been submitted' });

    const row = await prisma.mockTestAnswer.findUnique({
      where: { mockTestId_questionId: { mockTestId: id, questionId: String(questionId) } }
    });
    if (!row) return res.status(404).json({ error: 'Question is not part of this mock test' });

    const data: any = {};
    if (answer !== undefined) {
      let normalized: string | null = null;
      if (Array.isArray(answer)) {
        const labels = answer.map(a => String(a).trim()).filter(Boolean);
        normalized = labels.length ? labels.join(',') : null;
      } else if (answer !== null && String(answer).trim() !== '') {
        normalized = String(answer).trim().slice(0, 200);
      }
      data.userAnswer = normalized;
      data.answeredAt = normalized ? new Date() : null;
    }
    if (isMarkedForReview !== undefined) data.isMarkedForReview = Boolean(isMarkedForReview);
    if (timeTakenSeconds !== undefined) {
      data.timeTakenSeconds = Math.max(0, Math.min(36000, Math.round(Number(timeTakenSeconds) || 0)));
    }

    await prisma.mockTestAnswer.update({ where: { id: row.id }, data });
    return res.json({ saved: true, savedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Error saving mock answer:', error);
    return res.status(500).json({ error: 'Failed to save answer' });
  }
};

export const submitMockTest = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const now = new Date();

    const test = await prisma.mockTest.findFirst({
      where: { id, userId },
      include: {
        answers: {
          include: {
            question: {
              include: {
                answerKeys: true,
                explanation: true,
                optionExplanations: true
              }
            }
          }
        }
      }
    });
    if (!test) return res.status(404).json({ error: 'Mock test not found' });
    if (test.status !== 'in_progress') return res.status(409).json({ error: 'This mock test has already been submitted' });

    const questionIds = test.answers.map(a => a.questionId);
    const questionIdsWithSession = test.answers.map(a => a.question);

    const [priorCorrectRows, lastAttempt, progress, existingMistakes] = await Promise.all([
      prisma.userQuestionAttempt.findMany({
        where: { userId, isCorrect: true, isSkipped: false, questionId: { in: questionIds } },
        select: { questionId: true },
        distinct: ['questionId']
      }),
      prisma.userQuestionAttempt.findFirst({
        where: { userId, isSkipped: false },
        orderBy: { attemptedAt: 'desc' },
        select: { attemptedAt: true }
      }),
      prisma.userProgress.findUnique({ where: { userId } }),
      prisma.userMistake.findMany({ where: { userId, questionId: { in: questionIds } } })
    ]);

    const priorCorrect = new Set(priorCorrectRows.map(r => r.questionId));
    const mistakeMap = new Map(existingMistakes.map(m => [m.questionId, m]));
    void questionIdsWithSession;

    let totalMarksObtained = 0;
    let correctCount = 0;
    let incorrectCount = 0;
    let unattemptedCount = 0;
    let xpFromQuestions = 0;
    const attemptCreates: any[] = [];
    const answerUpdates: Array<{ id: string; data: any }> = [];
    const xpTransactions: Array<{ amount: number; reason: string; questionId?: string | null; dedupeKey?: string }> = [];
    const mistakeOps: Array<{ type: 'wrong' | 'correct'; questionId: string }> = [];

    for (const row of test.answers) {
      const q = row.question;
      const answer = parseStoredAnswer(row.userAnswer, q.type);
      const keys = extractKeys(q.answerKeys);
      const result = answer === null
        ? null
        : evaluateAnswer({
            type: q.type,
            marks: q.marks,
            answer,
            correctAnswers: keys.correctAnswers,
            alternateAnswers: keys.alternateAnswers,
            verificationStatus: keys.verificationStatus
          });

      const marksObtained = result?.marksObtained ?? 0;
      totalMarksObtained += marksObtained;

      let questionXp = 0;
      if (!result || result.status === 'unattempted') {
        unattemptedCount += 1;
        answerUpdates.push({
          id: row.id,
          data: { isCorrect: null, marksObtained: 0 }
        });
      } else {
        if (result.isCorrect) {
          correctCount += 1;
          if (!priorCorrect.has(q.id)) {
            questionXp = calculateXP({
              isCorrect: true,
              difficulty: q.difficulty as 'Easy' | 'Medium' | 'Hard',
              marks: q.marks,
              timeTaken: row.timeTakenSeconds ?? undefined
            });
            xpFromQuestions += questionXp;
            xpTransactions.push({ amount: questionXp, reason: 'mock_correct_solve', questionId: q.id });
          }
          mistakeOps.push({ type: 'correct', questionId: q.id });
        } else {
          incorrectCount += 1;
          mistakeOps.push({ type: 'wrong', questionId: q.id });
        }

        attemptCreates.push({
          userId,
          questionId: q.id,
          userAnswer: Array.isArray(answer) ? answer.join(',') : String(answer),
          isCorrect: result.isCorrect,
          isSkipped: false,
          marksObtained: result.marksObtained,
          verificationNote: result.verificationNote,
          timeTakenSeconds: row.timeTakenSeconds ?? null,
          xpEarned: questionXp,
          sessionId: `mock:${test.id}`,
          practiceMode: 'mock',
          attemptedAt: now
        });
        answerUpdates.push({
          id: row.id,
          data: { isCorrect: result.isCorrect, marksObtained: result.marksObtained }
        });
      }
    }

    totalMarksObtained = Math.round(totalMarksObtained * 1000) / 1000;
    const totalXpEarned = xpFromQuestions + MOCK_COMPLETION_XP;
    xpTransactions.push({
      amount: MOCK_COMPLETION_XP,
      reason: 'mock_complete',
      dedupeKey: `mock_complete:${test.id}`
    });

    // Streak (IST day based).
    let newStreak = progress?.currentStreak ?? 0;
    if (attemptCreates.length > 0) {
      if (!lastAttempt) newStreak = 1;
      else {
        const diff = dayDiffKeys(istDayKey(lastAttempt.attemptedAt), istDayKey(now));
        if (diff <= 0) newStreak = Math.max(1, newStreak);
        else if (diff === 1) newStreak = newStreak + 1;
        else newStreak = 1;
      }
    }

    const levelBefore = progress?.currentLevel ?? 1;
    const newTotalXp = (progress?.totalXp ?? 0) + totalXpEarned;
    const newLevel = getLevelForXP(newTotalXp).level;
    const longestStreak = Math.max(progress?.longestStreak ?? 0, newStreak);

    await prisma.$transaction(async tx => {
      for (const update of answerUpdates) {
        await tx.mockTestAnswer.update({ where: { id: update.id }, data: update.data });
      }
      if (attemptCreates.length > 0) {
        await tx.userQuestionAttempt.createMany({ data: attemptCreates });
      }
      for (const op of mistakeOps) {
        if (op.type === 'wrong') {
          await tx.userMistake.upsert({
            where: { userId_questionId: { userId, questionId: op.questionId } },
            update: { wrongCount: { increment: 1 }, lastWrongAt: now, revisedAt: null },
            create: { userId, questionId: op.questionId, wrongCount: 1, lastWrongAt: now, revisedAt: null }
          });
        } else {
          const existing = mistakeMap.get(op.questionId);
          if (existing && !existing.revisedAt) {
            await tx.userMistake.update({ where: { id: existing.id }, data: { revisedAt: now } });
          }
        }
      }
      await tx.mockTest.update({
        where: { id: test.id },
        data: { status: 'submitted', submittedAt: now, marksObtained: totalMarksObtained }
      });
      await tx.userProgress.upsert({
        where: { userId },
        update: {
          mockTestsTaken: { increment: 1 },
          questionsAnswered: { increment: attemptCreates.length },
          ...(correctCount > 0 ? { questionsCorrect: { increment: correctCount } } : {}),
          totalXp: newTotalXp,
          currentLevel: newLevel,
          currentStreak: newStreak,
          longestStreak
        },
        create: {
          userId,
          mockTestsTaken: 1,
          questionsAnswered: attemptCreates.length,
          questionsCorrect: correctCount,
          totalXp: newTotalXp,
          currentLevel: newLevel,
          currentStreak: newStreak,
          longestStreak
        }
      });
      for (const xp of xpTransactions) {
        try {
          await tx.xpTransaction.create({
            data: {
              userId,
              amount: xp.amount,
              reason: xp.reason,
              questionId: xp.questionId ?? null,
              dedupeKey: xp.dedupeKey ?? null
            }
          });
        } catch (error: any) {
          if (error?.code !== 'P2002') throw error;
        }
      }
    });

    const stats = await computeAchievementStats(userId);
    const newlyUnlocked = await syncAchievements(userId, stats);
    const questResult = await awardDailyQuests(userId);
    const finalProgress = await prisma.userProgress.findUnique({ where: { userId } });
    const levelAfter = getLevelProgress(finalProgress?.totalXp ?? newTotalXp);
    const levelUp = levelAfter.level > levelBefore ? { from: levelBefore, to: levelAfter.level, name: levelAfter.name } : null;

    const attempted = correctCount + incorrectCount;
    return res.json({
      id: test.id,
      status: 'submitted',
      testName: test.testName,
      totalQuestions: test.totalQuestions,
      totalMarks: test.totalMarks,
      marksObtained: totalMarksObtained,
      correctCount,
      incorrectCount,
      unattemptedCount,
      attemptedCount: attempted,
      accuracy: attempted > 0 ? Math.round((correctCount / attempted) * 10000) / 100 : 0,
      xpEarned: totalXpEarned,
      questXpAwarded: questResult.xpAwarded,
      totalXp: finalProgress?.totalXp ?? newTotalXp,
      level: levelAfter,
      levelUp,
      submittedAt: now,
      newlyUnlocked,
      dailyQuests: questResult.status.quests
    });
  } catch (error) {
    console.error('Error submitting mock test:', error);
    return res.status(500).json({ error: 'Failed to submit mock test' });
  }
};

export const getMockResult = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const test = await prisma.mockTest.findFirst({
      where: { id: req.params.id, userId },
      include: {
        answers: {
          include: {
            question: {
              include: {
                ...questionDetailInclude,
                answerKeys: true
              }
            }
          },
          orderBy: { orderIndex: 'asc' }
        },
        session: { include: { paper: { include: { exam: true } } } }
      }
    });
    if (!test) return res.status(404).json({ error: 'Mock test not found' });
    if (test.status === 'in_progress') {
      return res.status(409).json({ error: 'Submit the mock test before viewing results', status: test.status });
    }

    const history = await prisma.mockTest.findMany({
      where: { userId, status: 'submitted', id: { not: test.id }, ...testScope(departmentOf(req)) },
      select: { id: true, testName: true, marksObtained: true, totalMarks: true, submittedAt: true, totalQuestions: true },
      orderBy: { submittedAt: 'desc' },
      take: 8
    });

    let correctCount = 0;
    let incorrectCount = 0;
    let unattemptedCount = 0;
    const subjectMap = new Map<string, { subject: string; total: number; correct: number; incorrect: number; unattempted: number; marks: number }>();

    // Already-submitted attempts stay viewable after trial expiry; only premium solution content is withheld.
    const [canExplain, canSeeWrongOptions] = await Promise.all([
      canUse(req, FEATURE_KEYS.EXPLANATION_VIEW),
      canUse(req, FEATURE_KEYS.INCORRECT_OPTIONS_VIEW)
    ]);

    const questions = test.answers.map(row => {
      const q: any = row.question;
      const keys = extractKeys(q.answerKeys);
      const stored = parseStoredAnswer(row.userAnswer, q.type);
      const typeQuestion = q;
      let status: 'correct' | 'incorrect' | 'unattempted' = 'unattempted';
      let isCorrect: boolean | null = null;
      let marksObtained = 0;
      let verificationNote: string | null = null;
      let mta = false;

      if (stored !== null) {
        const graded = evaluateAnswer({
          type: q.type,
          marks: q.marks,
          answer: stored,
          correctAnswers: keys.correctAnswers,
          alternateAnswers: keys.alternateAnswers,
          verificationStatus: keys.verificationStatus
        });
        isCorrect = graded.isCorrect;
        status = graded.isCorrect ? 'correct' : 'incorrect';
        marksObtained = row.marksObtained ?? graded.marksObtained;
        verificationNote = graded.verificationNote;
        mta = graded.mta;
        if (graded.isCorrect) correctCount += 1;
        else incorrectCount += 1;
      } else {
        unattemptedCount += 1;
      }

      const subjectName = q.subject?.subjectName ?? 'Unclassified';
      if (!subjectMap.has(subjectName)) {
        subjectMap.set(subjectName, { subject: subjectName, total: 0, correct: 0, incorrect: 0, unattempted: 0, marks: 0 });
      }
      const subjectRow = subjectMap.get(subjectName)!;
      subjectRow.total += 1;
      subjectRow.marks += marksObtained || 0;
      if (status === 'correct') subjectRow.correct += 1;
      else if (status === 'incorrect') subjectRow.incorrect += 1;
      else subjectRow.unattempted += 1;

      void typeQuestion;
      return {
        questionId: row.questionId,
        orderIndex: row.orderIndex,
        question: sanitizeQuestion(q, true),
        userAnswer: stored,
        status,
        isCorrect,
        marksObtained,
        isMarkedForReview: row.isMarkedForReview,
        timeTakenSeconds: row.timeTakenSeconds,
        solution: {
          correctAnswers: keys.correctAnswers,
          acceptedAnswers: acceptedAnswerList(keys.correctAnswers, keys.alternateAnswers),
          mta,
          verificationStatus: keys.statuses,
          verificationNote,
          explanation: canExplain ? q.explanation?.explanationText ?? null : null,
          whyOthersAreWrong: canSeeWrongOptions
            ? q.optionExplanations.reduce((acc: Record<string, string>, oe: any) => {
                acc[oe.optionLabel] = oe.explanationText;
                return acc;
              }, {})
            : {},
          optionExplanations: canSeeWrongOptions
            ? q.optionExplanations.map((oe: any) => ({ optionLabel: oe.optionLabel, explanationText: oe.explanationText }))
            : [],
          locked: {
            explanation: !canExplain && Boolean(q.explanation),
            incorrectOptions: !canSeeWrongOptions && q.optionExplanations.length > 0
          }
        }
      };
    });

    const attempted = correctCount + incorrectCount;
    const startedAt = new Date(test.startedAt).getTime();
    const submittedAt = test.submittedAt ? new Date(test.submittedAt).getTime() : Date.now();

    return res.json({
      id: test.id,
      testName: test.testName,
      status: test.status,
      totalQuestions: test.totalQuestions,
      totalMarks: test.totalMarks,
      marksObtained: test.marksObtained ?? 0,
      durationMinutes: test.durationMinutes,
      startedAt: test.startedAt,
      submittedAt: test.submittedAt,
      timeTakenSeconds: Math.max(0, Math.round((submittedAt - startedAt) / 1000)),
      sessionId: test.sessionId,
      session: sessionMeta(test),
      isOfficial: Boolean(test.sessionId),
      correctCount,
      incorrectCount,
      unattemptedCount,
      attemptedCount: attempted,
      accuracy: attempted > 0 ? Math.round((correctCount / attempted) * 10000) / 100 : 0,
      scorePercent: test.totalMarks > 0 ? Math.round(((test.marksObtained ?? 0) / test.totalMarks) * 10000) / 100 : 0,
      subjectBreakdown: Array.from(subjectMap.values()).sort((a, b) => b.total - a.total),
      questions,
      history: history.map(h => ({
        id: h.id,
        testName: h.testName,
        marksObtained: h.marksObtained ?? 0,
        totalMarks: h.totalMarks,
        submittedAt: h.submittedAt
      })),
      note: 'Scores reflect GATE marking on this paper session. No official rank or percentile is calculated.'
    });
  } catch (error) {
    console.error('Error fetching mock result:', error);
    return res.status(500).json({ error: 'Failed to load mock result' });
  }
};
