import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { departmentOf, inDepartment } from '../services/department';
import { getLevelProgress } from '../services/gamification';
import { computeDailyQuestStatus, serializeProgress } from '../services/userStats';
import { getLatestAttemptsByQuestion } from '../services/questionService';
import { addDaysToKey, istDayKey } from '../utils/dates';

/** Aggregated dashboard payload for the authenticated Home screen. */
export const getHomeOverview = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const department = departmentOf(req);
    const scope = inDepartment(department);

    const [
      progress,
      quests,
      attempts,
      notesCount,
      mistakes,
      mockTests,
      achievementsEarned,
      subjects,
      questions
    ] = await Promise.all([
      prisma.userProgress.findUnique({ where: { userId } }),
      computeDailyQuestStatus(userId),
      prisma.userQuestionAttempt.findMany({
        where: { userId, isSkipped: false, question: scope },
        orderBy: { attemptedAt: 'desc' },
        select: {
          id: true,
          questionId: true,
          isCorrect: true,
          marksObtained: true,
          timeTakenSeconds: true,
          xpEarned: true,
          practiceMode: true,
          attemptedAt: true
        }
      }),
      prisma.userNote.count({ where: { userId } }),
      prisma.userMistake.findMany({ where: { userId }, select: { questionId: true, revisedAt: true } }),
      prisma.mockTest.findMany({
        where: { userId, answers: { some: { question: scope } } },
        orderBy: { startedAt: 'desc' },
        select: {
          id: true,
          testName: true,
          status: true,
          totalQuestions: true,
          totalMarks: true,
          marksObtained: true,
          durationMinutes: true,
          startedAt: true,
          submittedAt: true,
          _count: { select: { answers: true } }
        }
      }),
      prisma.userAchievement.findMany({ where: { userId }, orderBy: { earnedAt: 'desc' } }),
      prisma.subject.findMany({ where: { questions: { some: scope } }, select: { id: true, subjectCode: true, subjectName: true } }),
      prisma.question.findMany({
        where: scope,
        select: {
          id: true,
          subjectId: true,
          topicId: true,
          questionNumber: true,
          questionText: true,
          type: true,
          marks: true,
          session: {
            select: {
              sessionNumber: true,
              paper: { select: { paperCode: true, exam: { select: { year: true } } } }
            }
          }
        }
      })
    ]);

    const latest = await getLatestAttemptsByQuestion(userId, department);
    const questionMap = new Map(questions.map(q => [q.id, q]));
    // Bookmarks and mistakes are stored per account; show only this department's.
    const ownMistakes = mistakes.filter(m => questionMap.has(m.questionId));
    const bookmarks = await prisma.userBookmark.findMany({ where: { userId }, select: { questionId: true } });
    const subjectById = new Map(subjects.map(s => [s.id, s]));
    const mistakesByQuestion = new Map(ownMistakes.map(m => [m.questionId, m]));

    // ---- Subject coverage from actual latest attempts ----
    const subjectAgg = new Map<string, { available: number; attempted: number; correct: number }>();
    for (const q of questions) {
      if (!subjectAgg.has(q.subjectId)) subjectAgg.set(q.subjectId, { available: 0, attempted: 0, correct: 0 });
      const row = subjectAgg.get(q.subjectId)!;
      row.available += 1;
      const last = latest.get(q.id);
      if (last) {
        row.attempted += 1;
        if (last.isCorrect) row.correct += 1;
      }
    }
    const subjectOverview = subjects
      .map(subject => {
        const agg = subjectAgg.get(subject.id) ?? { available: 0, attempted: 0, correct: 0 };
        return {
          subjectCode: subject.subjectCode,
          subjectName: subject.subjectName,
          available: agg.available,
          attempted: agg.attempted,
          correct: agg.correct,
          accuracy: agg.attempted > 0 ? Math.round((agg.correct / agg.attempted) * 10000) / 100 : 0,
          coverage: agg.available > 0 ? Math.round((agg.attempted / agg.available) * 10000) / 100 : 0
        };
      })
      .filter(s => s.available > 0);

    // ---- Weak topics (latest attempt per question, minimum 2 unique questions) ----
    interface TopicAgg {
      topicId: string;
      attempted: number;
      correct: number;
      revision: number;
    }
    const topicAgg = new Map<string, TopicAgg>();
    for (const [questionId, last] of latest.entries()) {
      const q = questionMap.get(questionId);
      if (!q) continue;
      if (!topicAgg.has(q.topicId)) topicAgg.set(q.topicId, { topicId: q.topicId, attempted: 0, correct: 0, revision: 0 });
      const row = topicAgg.get(q.topicId)!;
      row.attempted += 1;
      if (last.isCorrect) row.correct += 1;
      else row.revision += 1;
    }
    const topicIds = Array.from(topicAgg.keys());
    const topicRows = topicIds.length
      ? await prisma.topic.findMany({
          where: { id: { in: topicIds } },
          select: { id: true, topicCode: true, topicName: true, subject: { select: { subjectCode: true, subjectName: true } } }
        })
      : [];
    const topicById = new Map(topicRows.map(t => [t.id, t]));
    const allTopicStats = Array.from(topicAgg.values())
      .map(row => {
        const topic = topicById.get(row.topicId);
        return {
          topicCode: topic?.topicCode ?? '',
          topicName: topic?.topicName ?? 'Unknown topic',
          subjectCode: topic?.subject?.subjectCode ?? '',
          subjectName: topic?.subject?.subjectName ?? 'Unclassified',
          attempted: row.attempted,
          correct: row.correct,
          accuracy: row.attempted > 0 ? Math.round((row.correct / row.attempted) * 10000) / 100 : 0,
          needsRevision: row.revision
        };
      });

    const weakTopics = allTopicStats
      .filter(t => t.attempted >= 2 && t.accuracy < 70)
      .sort((a, b) => a.accuracy - b.accuracy || b.attempted - a.attempted)
      .slice(0, 4);
    const strongTopics = allTopicStats
      .filter(t => t.attempted >= 2 && t.accuracy >= 80)
      .sort((a, b) => b.accuracy - a.accuracy || b.attempted - a.attempted)
      .slice(0, 4);

    // ---- Recent attempts ----
    const recentAttempts = attempts.slice(0, 6).map(a => {
      const q = questionMap.get(a.questionId);
      return {
        id: a.id,
        questionId: a.questionId,
        isCorrect: a.isCorrect,
        marksObtained: a.marksObtained ?? 0,
        timeTakenSeconds: a.timeTakenSeconds,
        xpEarned: a.xpEarned,
        practiceMode: a.practiceMode,
        attemptedAt: a.attemptedAt.toISOString(),
        question: q
          ? {
              questionNumber: q.questionNumber,
              excerpt: q.questionText.replace(/\s+/g, ' ').slice(0, 140),
              subjectName: subjectById.get(q.subjectId)?.subjectName ?? 'Unclassified',
              year: q.session.paper.exam.year,
              paperCode: q.session.paper.paperCode,
              sessionNumber: q.session.sessionNumber,
              type: q.type
            }
          : null
      };
    });

    // ---- Mock summary ----
    const completedMocks = mockTests.filter(m => m.status === 'submitted');
    const inProgressMocks = mockTests.filter(m => m.status === 'in_progress');
    const averageMockPercent =
      completedMocks.length > 0
        ? Math.round(
            (completedMocks.reduce((sum, m) => sum + (m.totalMarks > 0 ? ((m.marksObtained ?? 0) / m.totalMarks) * 100 : 0), 0) /
              completedMocks.length) *
              100
          ) / 100
        : 0;

    const totalQuestions = questions.length;
    const uniqueAttempted = latest.size;
    const uniqueCorrect = Array.from(latest.values()).filter(a => a.isCorrect).length;
    const todayKey = istDayKey();

    // ---- Questions solved on each of the last 14 days (IST), oldest first ----
    const days = new Map<string, { attempts: number; correct: number }>();
    for (let i = 13; i >= 0; i--) days.set(addDaysToKey(todayKey, -i), { attempts: 0, correct: 0 });
    for (const attempt of attempts) {
      const bucket = days.get(istDayKey(attempt.attemptedAt));
      if (!bucket) continue;
      bucket.attempts += 1;
      if (attempt.isCorrect) bucket.correct += 1;
    }

    return res.json({
      day: todayKey,
      activity: Array.from(days, ([date, b]) => ({ date, ...b })),
      progress: serializeProgress(progress),
      level: getLevelProgress(progress?.totalXp ?? 0),
      quests,
      stats: {
        totalAttempts: attempts.length,
        uniqueAttempted,
        uniqueCorrect,
        accuracy:
          attempts.length > 0
            ? Math.round((attempts.filter(a => a.isCorrect).length / attempts.length) * 10000) / 100
            : 0,
        coverage: totalQuestions > 0 ? Math.round((uniqueAttempted / questions.length) * 10000) / 100 : 0,
        totalQuestions,
        bookmarkedCount: bookmarks.filter(b => questionMap.has(b.questionId)).length,
        notesCount,
        mistakesToRevise: ownMistakes.filter(m => !m.revisedAt).length,
        mistakesTotal: ownMistakes.length,
        distinctSessionsPracticed: new Set(
          attempts
            .map(a => {
              const q = questionMap.get(a.questionId);
              return q ? `${q.session.paper.exam.year}-${q.session.paper.paperCode}-${q.session.sessionNumber}` : null;
            })
            .filter(Boolean)
        ).size
      },
      subjectOverview: subjectOverview.sort((a, b) => b.attempted - a.attempted || b.available - a.available).slice(0, 8),
      allSubjects: subjectOverview.sort((a, b) => a.subjectName.localeCompare(b.subjectName)),
      weakTopics,
      strongTopics,
      recentAttempts,
      mistakesByQuestionSize: mistakesByQuestion.size,
      mockSummary: {
        completed: completedMocks.length,
        inProgress: inProgressMocks.length,
        averageScorePercent: averageMockPercent,
        inProgressTests: inProgressMocks.slice(0, 2).map(m => ({
          id: m.id,
          testName: m.testName,
          totalQuestions: m.totalQuestions,
          durationMinutes: m.durationMinutes,
          startedAt: m.startedAt
        })),
        latest: completedMocks[0]
          ? {
              id: completedMocks[0].id,
              testName: completedMocks[0].testName,
              marksObtained: completedMocks[0].marksObtained ?? 0,
              totalMarks: completedMocks[0].totalMarks,
              totalQuestions: completedMocks[0].totalQuestions,
              submittedAt: completedMocks[0].submittedAt
            }
          : null
      },
      achievements: {
        earnedCount: achievementsEarned.length,
        recent: achievementsEarned.slice(0, 3).map(a => ({
          code: a.achievementCode,
          name: a.achievementName,
          description: a.achievementDescription,
          earnedAt: a.earnedAt
        }))
      }
    });
  } catch (error) {
    console.error('Error building home overview:', error);
    return res.status(500).json({ error: 'Failed to load dashboard' });
  }
};
