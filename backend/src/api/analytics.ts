import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { departmentOf, inDepartment } from '../services/department';
import { getLevelProgress } from '../services/gamification';
import { addDaysToKey, istDayKey } from '../utils/dates';

const HEATMAP_DAYS = 91;

const countOwnQuestions = (rows: Array<{ questionId: string }>, own: Map<string, unknown>) =>
  rows.filter(r => own.has(r.questionId)).length;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export const getMyAnalytics = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const todayKey = istDayKey();
    const scope = inDepartment(departmentOf(req));

    const [progress, attempts, skippedCount, allQuestions, subjects, topics, questions] = await Promise.all([
      prisma.userProgress.findUnique({ where: { userId } }),
      prisma.userQuestionAttempt.findMany({
        where: { userId, isSkipped: false, question: scope },
        orderBy: { attemptedAt: 'asc' },
        select: {
          id: true,
          questionId: true,
          userAnswer: true,
          isCorrect: true,
          marksObtained: true,
          timeTakenSeconds: true,
          xpEarned: true,
          practiceMode: true,
          attemptedAt: true
        }
      }),
      prisma.userQuestionAttempt.count({ where: { userId, isSkipped: true, question: scope } }),
      prisma.question.groupBy({ where: scope, by: ['subjectId'], _count: { _all: true } }),
      prisma.subject.findMany({ where: { questions: { some: scope } }, select: { id: true, subjectCode: true, subjectName: true, _count: { select: { topics: { where: { questions: { some: scope } } } } } } }),
      prisma.topic.findMany({ where: { questions: { some: scope } }, select: { id: true, topicCode: true, topicName: true, subjectId: true, _count: { select: { questions: { where: scope } } } } }),
      prisma.question.findMany({
        where: scope,
        select: {
          id: true,
          questionText: true,
          questionNumber: true,
          type: true,
          marks: true,
          difficulty: true,
          subjectId: true,
          topicId: true,
          session: {
            select: {
              sessionNumber: true,
              paper: { select: { paperCode: true, exam: { select: { year: true } } } }
            }
          }
        }
      })
    ]);

    const questionMap = new Map(questions.map(q => [q.id, q]));
    const subjectById = new Map(subjects.map(s => [s.id, s]));
    const topicById = new Map(topics.map(t => [t.id, t]));
    const availableBySubject = new Map(allQuestions.map(r => [r.subjectId, r._count._all]));
    const totalAvailable = questions.length;

    // ---------- Overall totals ----------
    const totalAttempts = attempts.length;
    const correctAttempts = attempts.filter(a => a.isCorrect).length;
    const totalStudySeconds = attempts.reduce((sum, a) => sum + (a.timeTakenSeconds ?? 0), 0);
    const totalNetMarks = round2(attempts.reduce((sum, a) => sum + (a.marksObtained ?? 0), 0));

    const uniqueAttempted = new Set<string>();
    const uniqueCorrect = new Set<string>();
    const latestByQuestion = new Map<string, (typeof attempts)[number]>();
    for (const attempt of attempts) {
      uniqueAttempted.add(attempt.questionId);
      if (attempt.isCorrect) uniqueCorrect.add(attempt.questionId);
      latestByQuestion.set(attempt.questionId, attempt);
    }
    let latestIncorrectQuestions = 0;
    for (const attempt of latestByQuestion.values()) if (!attempt.isCorrect) latestIncorrectQuestions += 1;

    // ---------- Daily activity (last 91 days, IST) ----------
    const dayBuckets = new Map<string, { attempts: number; correct: number; studySeconds: number; xp: number; marks: number }>();
    const startKey = addDaysToKey(todayKey, -(HEATMAP_DAYS - 1));
    for (let i = 0; i < HEATMAP_DAYS; i++) {
      dayBuckets.set(addDaysToKey(startKey, i), { attempts: 0, correct: 0, studySeconds: 0, xp: 0, marks: 0 });
    }
    for (const attempt of attempts) {
      const key = istDayKey(attempt.attemptedAt);
      const bucket = dayBuckets.get(key);
      if (!bucket) continue;
      bucket.attempts += 1;
      if (attempt.isCorrect) bucket.correct += 1;
      bucket.studySeconds += attempt.timeTakenSeconds ?? 0;
      bucket.xp += attempt.xpEarned ?? 0;
      bucket.marks += attempt.marksObtained ?? 0;
    }
    const dailyActivity = Array.from(dayBuckets.entries()).map(([date, b]) => ({
      date,
      attempts: b.attempts,
      correct: b.correct,
      accuracy: b.attempts > 0 ? round2((b.correct / b.attempts) * 100) : 0,
      studySeconds: b.studySeconds,
      studyMinutes: Math.round(b.studySeconds / 60),
      xp: b.xp,
      marks: round2(b.marks)
    }));

    let activeDays = 0;
    let currentActivityStreak = 0;
    for (const day of dailyActivity) {
      if (day.attempts > 0) activeDays += 1;
    }
    for (let i = dailyActivity.length - 1; i >= 0; i--) {
      if (dailyActivity[i].attempts > 0) currentActivityStreak += 1;
      else if (i === dailyActivity.length - 1) continue; // today may not have activity yet
      else break;
    }

    // ---------- Subject statistics ----------
    interface SubjectStat {
      subjectCode: string;
      subjectName: string;
      totalAvailable: number;
      topicsCount: number;
      attempts: number;
      correct: number;
      accuracy: number;
      studySeconds: number;
      uniqueAttempted: number;
      uniqueCorrect: number;
      coverage: number;
      mastery: number;
      lastAttemptAt: string | null;
      needsRevision: number;
    }
    const subjectStats: SubjectStat[] = subjects.map(subject => {
      const available = availableBySubject.get(subject.id) ?? 0;
      const subjectAttempts = attempts.filter(a => questionMap.get(a.questionId)?.subjectId === subject.id);
      const correct = subjectAttempts.filter(a => a.isCorrect).length;
      const uAttempted = new Set(subjectAttempts.map(a => a.questionId));
      const uCorrect = new Set(subjectAttempts.filter(a => a.isCorrect).map(a => a.questionId));
      let needsRevision = 0;
      for (const [qid, latest] of latestByQuestion.entries()) {
        if (!latest.isCorrect && questionMap.get(qid)?.subjectId === subject.id) needsRevision += 1;
      }
      return {
        subjectCode: subject.subjectCode,
        subjectName: subject.subjectName,
        totalAvailable: available,
        topicsCount: subject._count.topics,
        attempts: subjectAttempts.length,
        correct,
        accuracy: subjectAttempts.length > 0 ? round2((correct / subjectAttempts.length) * 100) : 0,
        studySeconds: subjectAttempts.reduce((sum, a) => sum + (a.timeTakenSeconds ?? 0), 0),
        uniqueAttempted: uAttempted.size,
        uniqueCorrect: uCorrect.size,
        coverage: available > 0 ? round2((uAttempted.size / available) * 100) : 0,
        mastery: available > 0 ? round2((uCorrect.size / available) * 100) : 0,
        lastAttemptAt: subjectAttempts.length > 0 ? subjectAttempts[subjectAttempts.length - 1].attemptedAt.toISOString() : null,
        needsRevision
      };
    }).sort((a, b) => b.attempts - a.attempts || b.totalAvailable - a.totalAvailable);

    // ---------- Topic statistics ----------
    const topicAttempts = new Map<string, typeof attempts>();
    for (const attempt of attempts) {
      const topicId = questionMap.get(attempt.questionId)?.topicId;
      if (!topicId) continue;
      if (!topicAttempts.has(topicId)) topicAttempts.set(topicId, []);
      topicAttempts.get(topicId)!.push(attempt);
    }

    interface TopicStat {
      topicCode: string;
      topicName: string;
      subjectCode: string;
      subjectName: string;
      totalAvailable: number;
      attempts: number;
      correct: number;
      accuracy: number;
      uniqueAttempted: number;
      uniqueCorrect: number;
      coverage: number;
      mastery: number;
      needsRevision: number;
      lastAttemptAt: string | null;
      status: 'strong' | 'steady' | 'weak';
    }
    const topicStats: TopicStat[] = [];
    for (const [topicId, list] of topicAttempts.entries()) {
      const topic = topicById.get(topicId);
      if (!topic) continue;
      const subject = subjectById.get(topic.subjectId);
      const correct = list.filter(a => a.isCorrect).length;
      const accuracy = round2((correct / list.length) * 100);
      const uAttempted = new Set(list.map(a => a.questionId));
      const uCorrect = new Set(list.filter(a => a.isCorrect).map(a => a.questionId));
      let needsRevision = 0;
      for (const qid of uAttempted) {
        const latest = latestByQuestion.get(qid);
        if (latest && !latest.isCorrect) needsRevision += 1;
      }
      const available = topic._count.questions;
      topicStats.push({
        topicCode: topic.topicCode,
        topicName: topic.topicName,
        subjectCode: subject?.subjectCode ?? '',
        subjectName: subject?.subjectName ?? 'Unclassified',
        totalAvailable: available,
        attempts: list.length,
        correct,
        accuracy,
        uniqueAttempted: uAttempted.size,
        uniqueCorrect: uCorrect.size,
        coverage: available > 0 ? round2((uAttempted.size / available) * 100) : 0,
        mastery: available > 0 ? round2((uCorrect.size / available) * 100) : 0,
        needsRevision,
        lastAttemptAt: list[list.length - 1].attemptedAt.toISOString(),
        status: accuracy >= 75 ? 'strong' : accuracy < 60 ? 'weak' : 'steady'
      });
    }
    topicStats.sort((a, b) => b.attempts - a.attempts || a.accuracy - b.accuracy);

    // Untouched topics with the largest question pools.
    const untouchedTopics = topics
      .filter(t => !topicAttempts.has(t.id) && t._count.questions > 0)
      .map(t => {
        const subject = subjectById.get(t.subjectId);
        return {
          topicCode: t.topicCode,
          topicName: t.topicName,
          subjectCode: subject?.subjectCode ?? '',
          subjectName: subject?.subjectName ?? 'Unclassified',
          totalAvailable: t._count.questions
        };
      })
      .sort((a, b) => b.totalAvailable - a.totalAvailable)
      .slice(0, 12);

    // ---------- Difficulty & type breakdown ----------
    const buildBreakdown = (key: 'difficulty' | 'type') => {
      const groups = new Map<string, { attempts: number; correct: number; studySeconds: number }>();
      for (const attempt of attempts) {
        const q = questionMap.get(attempt.questionId);
        if (!q) continue;
        const k = String(q[key]);
        if (!groups.has(k)) groups.set(k, { attempts: 0, correct: 0, studySeconds: 0 });
        const g = groups.get(k)!;
        g.attempts += 1;
        if (attempt.isCorrect) g.correct += 1;
        g.studySeconds += attempt.timeTakenSeconds ?? 0;
      }
      return Array.from(groups.entries()).map(([name, g]) => ({
        name,
        attempts: g.attempts,
        correct: g.correct,
        accuracy: g.attempts > 0 ? round2((g.correct / g.attempts) * 100) : 0,
        studySeconds: g.studySeconds,
        averageTimeSeconds: g.attempts > 0 ? Math.round(g.studySeconds / g.attempts) : 0
      }));
    };

    // ---------- Recent activity ----------
    const recentAttempts = attempts.slice(-12).reverse().map(a => {
      const q = questionMap.get(a.questionId);
      return {
        id: a.id,
        questionId: a.questionId,
        questionNumber: q?.questionNumber ?? null,
        questionExcerpt: q ? q.questionText.replace(/\s+/g, ' ').slice(0, 150) : '',
        subjectName: q ? subjectById.get(q.subjectId)?.subjectName ?? 'Unclassified' : 'Unclassified',
        topicName: q ? topicById.get(q.topicId)?.topicName ?? '' : '',
        year: q?.session.paper.exam.year ?? null,
        paperCode: q?.session.paper.paperCode ?? null,
        sessionNumber: q?.session.sessionNumber ?? null,
        type: q?.type ?? null,
        difficulty: q?.difficulty ?? null,
        marks: q?.marks ?? null,
        isCorrect: a.isCorrect,
        marksObtained: round2(a.marksObtained ?? 0),
        xpEarned: a.xpEarned,
        timeTakenSeconds: a.timeTakenSeconds,
        practiceMode: a.practiceMode,
        attemptedAt: a.attemptedAt.toISOString()
      };
    });

    // ---------- Deterministic recommendations ----------
    const recommendations: Array<{ type: string; title: string; detail: string }> = [];
    if (totalAttempts === 0) {
      recommendations.push(
        { type: 'start', title: 'Solve your first PYQ', detail: 'Browse the PYQ Explorer or start a short subject practice set to calibrate your strengths.' },
        { type: 'plan', title: 'Set a study plan', detail: 'Choose a daily study time and target exam year in the Study Planner to build a realistic routine.' },
        { type: 'mock', title: 'Try a 10-question warm-up', detail: 'Use Practice → Random to get a feel for MCQ, MSQ and NAT question formats.' }
      );
    } else {
      const weakTopics = topicStats.filter(t => t.attempts >= 2 && t.accuracy < 65).slice(0, 3);
      for (const topic of weakTopics) {
        recommendations.push({
          type: 'weak',
          title: `Focus on ${topic.topicName}`,
          detail: `${topic.accuracy}% accuracy across ${topic.attempts} attempts. Queue a targeted revision set.`
        });
      }
      const revisionTopics = [...topicStats].filter(t => t.needsRevision > 0).sort((a, b) => b.needsRevision - a.needsRevision).slice(0, 2);
      for (const topic of revisionTopics) {
        if (weakTopics.some(w => w.topicCode === topic.topicCode)) continue;
        recommendations.push({
          type: 'revision',
          title: `Revisit ${topic.topicName}`,
          detail: `${topic.needsRevision} question${topic.needsRevision === 1 ? '' : 's'} in this topic were last answered incorrectly.`
        });
      }
      const unattemptedSubject = subjectStats.find(s => s.attempts === 0 && s.totalAvailable >= 10);
      if (unattemptedSubject) {
        recommendations.push({
          type: 'explore',
          title: `Open up ${unattemptedSubject.subjectName}`,
          detail: `${unattemptedSubject.totalAvailable} PYQs available and none attempted yet.`
        });
      }
      if ((progress?.mockTestsTaken ?? 0) === 0 && totalAttempts >= 5) {
        recommendations.push({ type: 'mock', title: 'Take a timed mock test', detail: 'You have enough practice history to benchmark yourself with a full previous-year paper.' });
      }
      if (totalAttempts >= 10 && round2((correctAttempts / totalAttempts) * 100) >= 80) {
        recommendations.push({ type: 'challenge', title: 'Raise the difficulty', detail: 'Your accuracy is above 80%. Try Hard-only custom practice or a full mock to stretch further.' });
      }
      const today = dailyActivity[dailyActivity.length - 1];
      if (today && today.attempts === 0) {
        recommendations.push({ type: 'streak', title: 'Keep your streak alive', detail: 'No questions solved today yet. A quick 10-question warm-up protects your consistency.' });
      }
    }

    const level = getLevelProgress(progress?.totalXp ?? 0);

    return res.json({
      generatedAt: new Date().toISOString(),
      day: todayKey,
      totals: {
        totalAttempts,
        uniqueQuestionsAttempted: uniqueAttempted.size,
        uniqueQuestionsCorrect: uniqueCorrect.size,
        correctAttempts,
        incorrectAttempts: totalAttempts - correctAttempts,
        accuracy: totalAttempts > 0 ? round2((correctAttempts / totalAttempts) * 100) : 0,
        totalStudySeconds,
        totalStudyMinutes: Math.round(totalStudySeconds / 60),
        averageTimeSeconds: totalAttempts > 0 ? Math.round(totalStudySeconds / totalAttempts) : 0,
        totalNetMarks,
        totalXp: progress?.totalXp ?? 0,
        level,
        currentStreak: progress?.currentStreak ?? 0,
        longestStreak: progress?.longestStreak ?? 0,
        mockTestsTaken: progress?.mockTestsTaken ?? 0,
        revisedQuestions: await countOwnQuestions(await prisma.userMistake.findMany({ where: { userId, revisedAt: { not: null } }, select: { questionId: true } }), questionMap),
        activeDays,
        currentActivityStreak,
        latestIncorrectQuestions,
        skippedCount,
        availableQuestions: totalAvailable,
        coverage: totalAvailable > 0 ? round2((uniqueAttempted.size / totalAvailable) * 100) : 0
      },
      dailyActivity,
      subjectStats,
      topicStats,
      untouchedTopics,
      difficultyStats: buildBreakdown('difficulty'),
      typeStats: buildBreakdown('type'),
      recentAttempts,
      recommendations
    });
  } catch (error) {
    console.error('Error fetching analytics:', error);
    return res.status(500).json({ error: 'Failed to fetch analytics' });
  }
};
