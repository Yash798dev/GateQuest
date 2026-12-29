import { Response } from 'express';
import { markQuestionViewed } from '../services/engagement/activity';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { canUse } from '../middleware/access';
import { departmentOf, inDepartment } from '../services/department';
import { FEATURE_KEYS } from '../services/access/featureRegistry';
import { acceptedAnswerList, evaluateAnswer } from '../services/evaluation';
import {
  buildQuestionFilters,
  extractKeys,
  getLatestAttemptsByQuestion,
  getQuestionStates,
  questionDetailInclude,
  questionListInclude,
  sanitizeQuestion
} from '../services/questionService';

const DIFFICULTY_RANK: Record<string, number> = { Easy: 0, Medium: 1, Hard: 2 };

export const getQuestions = async (req: AuthRequest, res: Response) => {
  try {
    const {
      year,
      department,
      subject,
      topic,
      type,
      difficulty,
      section,
      marks,
      paper,
      session,
      query,
      search,
      attempted,
      status,
      bookmarked,
      sort = 'order',
      limit = 50,
      offset = 0
    } = req.query;

    const userId = req.userId;
    const where = buildQuestionFilters({
      year,
      paper,
      session,
      subject,
      topic,
      type,
      difficulty,
      marks,
      section,
      query: query ?? search
    }, departmentOf(req));

    const and: any[] = where.AND ? [...where.AND] : [];
    if (department) {
      and.push({ session: { paper: { exam: { departmentCode: String(department) } } } });
    }

    // Personal filters (attempted / correct / incorrect / bookmarked / unattempted).
    const needsUser = Boolean(attempted || status || bookmarked);
    if (needsUser) {
      if (!userId) {
        return res.status(401).json({ error: 'Authentication is required for personal filters' });
      }
      const [attempts, bookmarks, latestMap] = await Promise.all([
        prisma.userQuestionAttempt.findMany({
          where: { userId, isSkipped: false },
          select: { questionId: true }
        }),
        prisma.userBookmark.findMany({ where: { userId }, select: { questionId: true } }),
        getLatestAttemptsByQuestion(userId, departmentOf(req))
      ]);
      const attemptedIds = new Set(attempts.map(a => a.questionId));
      const bookmarkedIds = new Set(bookmarks.map(b => b.questionId));

      if (attempted === 'attempted') and.push({ id: { in: Array.from(attemptedIds) } });
      if (attempted === 'unattempted') and.push({ id: { notIn: Array.from(attemptedIds) } });
      if (status === 'correct') {
        const ids = Array.from(latestMap.values()).filter(a => a.isCorrect).map(a => a.questionId);
        and.push({ id: { in: ids } });
      }
      if (status === 'incorrect') {
        const ids = Array.from(latestMap.values()).filter(a => !a.isCorrect).map(a => a.questionId);
        and.push({ id: { in: ids } });
      }
      if (bookmarked === 'true' || bookmarked === 'bookmarked') {
        and.push({ id: { in: Array.from(bookmarkedIds) } });
      }
    }

    const finalWhere = and.length > 0 ? { AND: and } : {};

    let orderBy: any[] = [
      { session: { paper: { exam: { year: 'desc' } } } },
      { session: { paper: { paperCode: 'asc' } } },
      { session: { sessionNumber: 'asc' } },
      { questionNumber: 'asc' }
    ];
    if (sort === 'year_asc') {
      orderBy = [
        { session: { paper: { exam: { year: 'asc' } } } },
        { session: { paper: { paperCode: 'asc' } } },
        { session: { sessionNumber: 'asc' } },
        { questionNumber: 'asc' }
      ];
    } else if (sort === 'recent') {
      orderBy = [{ createdAt: 'desc' }];
    }

    const take = Math.min(Math.max(Number(limit) || 25, 1), 100);
    const skip = Math.max(Number(offset) || 0, 0);

    const [questions, total] = await Promise.all([
      prisma.question.findMany({
        where: finalWhere,
        include: questionListInclude,
        orderBy,
        take: sort === 'difficulty' ? Math.max(take + skip, 500) : take,
        skip: sort === 'difficulty' ? 0 : skip
      }),
      prisma.question.count({ where: finalWhere })
    ]);

    let shaped = questions;
    if (sort === 'difficulty') {
      shaped = [...questions]
        .sort((a, b) => (DIFFICULTY_RANK[a.difficulty] ?? 0) - (DIFFICULTY_RANK[b.difficulty] ?? 0))
        .slice(skip, skip + take);
    }

    const states = await getQuestionStates(userId, shaped.map(q => q.id));
    const items = shaped.map(q => ({
      ...sanitizeQuestion(q),
      userState: userId ? states[q.id] ?? null : null
    }));

    return res.json({ questions: items, total, limit: take, offset: skip });
  } catch (error) {
    console.error('Error fetching questions:', error);
    return res.status(500).json({ error: 'Failed to fetch questions' });
  }
};

export const getQuestionById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const scope = inDepartment(departmentOf(req));
    const question = await prisma.question.findFirst({
      where: { id, ...scope },
      include: questionDetailInclude
    });
    if (!question) return res.status(404).json({ error: 'Question not found' });
    if (req.userId) await markQuestionViewed(req.userId);

    const [states, related] = await Promise.all([
      getQuestionStates(req.userId, [id]),
      prisma.question.findMany({
        where: { topicId: question.topicId, id: { not: id }, ...scope },
        include: questionListInclude,
        orderBy: [{ session: { paper: { exam: { year: 'desc' } } } }, { questionNumber: 'asc' }],
        take: 4
      })
    ]);

    return res.json({
      ...sanitizeQuestion(question),
      userState: req.userId ? states[id] ?? null : null,
      related: related.map(q => sanitizeQuestion(q))
    });
  } catch (error) {
    console.error('Error fetching question:', error);
    return res.status(500).json({ error: 'Failed to fetch question' });
  }
};

export const getRandomQuestion = async (req: AuthRequest, res: Response) => {
  try {
    const { subject, topic, difficulty, type, year } = req.query;
    const where = buildQuestionFilters({ subject, topic, difficulty, type, year }, departmentOf(req));
    const count = await prisma.question.count({ where });
    if (count === 0) return res.status(404).json({ error: 'No questions found' });
    const randomIndex = Math.floor(Math.random() * count);

    const question = await prisma.question.findFirst({
      where,
      include: questionDetailInclude,
      skip: randomIndex
    });
    if (!question) return res.status(404).json({ error: 'No questions found' });

    const states = await getQuestionStates(req.userId, [question.id]);
    return res.json({
      ...sanitizeQuestion(question),
      userState: req.userId ? states[question.id] ?? null : null
    });
  } catch (error) {
    console.error('Error fetching random question:', error);
    return res.status(500).json({ error: 'Failed to fetch random question' });
  }
};

/**
 * Stateless grading endpoint (does not save an attempt). The stateful practice
 * workflow uses POST /api/practice/answer so XP and progress are awarded once.
 */
export const submitAnswer = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { answer } = req.body;

    const question = await prisma.question.findFirst({
      where: { id, ...inDepartment(departmentOf(req)) },
      include: {
        answerKeys: true,
        options: true,
        explanation: true,
        optionExplanations: true
      }
    });
    if (!question) return res.status(404).json({ error: 'Question not found' });

    const keys = extractKeys(question.answerKeys);
    const result = evaluateAnswer({
      type: question.type,
      marks: question.marks,
      answer,
      correctAnswers: keys.correctAnswers,
      alternateAnswers: keys.alternateAnswers,
      verificationStatus: keys.verificationStatus
    });

    const [canExplain, canSeeWrongOptions] = await Promise.all([
      canUse(req, FEATURE_KEYS.EXPLANATION_VIEW),
      canUse(req, FEATURE_KEYS.INCORRECT_OPTIONS_VIEW)
    ]);

    return res.json({
      isCorrect: result.isCorrect,
      status: result.status,
      marksObtained: result.marksObtained,
      mta: result.mta,
      correctAnswers: result.correctAnswers,
      acceptedAnswers: acceptedAnswerList(keys.correctAnswers, keys.alternateAnswers),
      verificationStatus: keys.statuses,
      verificationNote: result.verificationNote,
      saved: false,
      explanation: canExplain ? question.explanation?.explanationText ?? null : null,
      whyOthersAreWrong: canSeeWrongOptions
        ? question.optionExplanations.reduce((acc: Record<string, string>, oe) => {
            acc[oe.optionLabel] = oe.explanationText;
            return acc;
          }, {})
        : {},
      locked: {
        explanation: !canExplain && Boolean(question.explanation),
        incorrectOptions: !canSeeWrongOptions && question.optionExplanations.length > 0
      }
    });
  } catch (error) {
    console.error('Error submitting answer:', error);
    return res.status(500).json({ error: 'Failed to submit answer' });
  }
};

export const getFilters = async (req: AuthRequest, res: Response) => {
  try {
    const department = departmentOf(req);
    const scope = inDepartment(department);
    const [years, subjects, topics, typeRows, difficultyRows, markRows, sectionRows, paperRows, totalQuestions] = await Promise.all([
      prisma.exam.findMany({ where: { departmentCode: department }, select: { year: true }, orderBy: { year: 'desc' } }),
      prisma.subject.findMany({ where: { questions: { some: scope } }, select: { subjectCode: true, subjectName: true }, orderBy: { subjectName: 'asc' } }),
      prisma.topic.findMany({
        where: { questions: { some: scope } },
        select: { topicCode: true, topicName: true, subject: { select: { subjectCode: true, subjectName: true } } },
        orderBy: { topicName: 'asc' }
      }),
      prisma.question.groupBy({ where: scope, by: ['type'], _count: { _all: true } }),
      prisma.question.groupBy({ where: scope, by: ['difficulty'], _count: { _all: true } }),
      prisma.question.groupBy({ where: scope, by: ['marks'], _count: { _all: true } }),
      prisma.question.groupBy({ where: scope, by: ['section'], _count: { _all: true } }),
      prisma.paper.findMany({
        where: { exam: { departmentCode: department } },
        select: {
          paperCode: true,
          paperName: true,
          exam: { select: { year: true, departmentCode: true } },
          sessions: { select: { sessionNumber: true, _count: { select: { questions: true } } }, orderBy: { sessionNumber: 'asc' } }
        },
        orderBy: [{ exam: { year: 'desc' } }, { paperCode: 'asc' }]
      }),
      prisma.question.count({ where: scope })
    ]);

    return res.json({
      years: years.map(y => y.year),
      subjects,
      topics,
      types: typeRows.map(r => ({ value: r.type, count: r._count._all })),
      difficulties: difficultyRows.map(r => ({ value: r.difficulty, count: r._count._all })),
      marks: markRows.map(r => ({ value: r.marks, count: r._count._all })).sort((a, b) => a.value - b.value),
      sections: sectionRows.map(r => ({ value: r.section, count: r._count._all })),
      papers: paperRows.map(p => ({
        year: p.exam.year,
        departmentCode: p.exam.departmentCode,
        paperCode: p.paperCode,
        paperName: p.paperName,
        sessions: p.sessions.map(s => ({ sessionNumber: s.sessionNumber, questionCount: s._count.questions }))
      })),
      totalQuestions
    });
  } catch (error) {
    console.error('Error fetching filters:', error);
    return res.status(500).json({ error: 'Failed to fetch filters' });
  }
};

/** Per-year progress (tried / right / wrong) from the signed-in user's latest attempts. */
export const getPaperProgress = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const latest = await getLatestAttemptsByQuestion(userId, departmentOf(req));
    const ids = Array.from(latest.keys());
    const years: Record<string, { tried: number; right: number; wrong: number }> = {};
    if (ids.length > 0) {
      const rows = await prisma.question.findMany({
        where: { id: { in: ids } },
        select: { id: true, session: { select: { paper: { select: { exam: { select: { year: true } } } } } } }
      });
      for (const row of rows) {
        const year = row.session?.paper?.exam?.year;
        if (!year) continue;
        const attempt = latest.get(row.id)!;
        const bucket = (years[String(year)] ??= { tried: 0, right: 0, wrong: 0 });
        bucket.tried += 1;
        if (attempt.isCorrect) bucket.right += 1;
        else bucket.wrong += 1;
      }
    }
    return res.json({ years });
  } catch (error) {
    console.error('Error fetching paper progress:', error);
    return res.status(500).json({ error: 'Failed to fetch paper progress' });
  }
};

/** Right/wrong totals per subject and per question type from the user's latest attempts. */
export const getSubjectProgress = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const latest = await getLatestAttemptsByQuestion(userId, departmentOf(req));
    const ids = Array.from(latest.keys());
    const subjects: Record<string, { tried: number; right: number; wrong: number }> = {};
    const types: Record<string, { tried: number; right: number }> = {};
    if (ids.length > 0) {
      const rows = await prisma.question.findMany({
        where: { id: { in: ids } },
        select: { id: true, type: true, subject: { select: { subjectCode: true } } }
      });
      for (const row of rows) {
        const attempt = latest.get(row.id)!;
        const code = row.subject?.subjectCode;
        if (code) {
          const b = (subjects[code] ??= { tried: 0, right: 0, wrong: 0 });
          b.tried += 1;
          if (attempt.isCorrect) b.right += 1;
          else b.wrong += 1;
        }
        const t = (types[row.type] ??= { tried: 0, right: 0 });
        t.tried += 1;
        if (attempt.isCorrect) t.right += 1;
      }
    }
    return res.json({ subjects, types });
  } catch (error) {
    console.error('Error fetching subject progress:', error);
    return res.status(500).json({ error: 'Failed to fetch subject progress' });
  }
};
