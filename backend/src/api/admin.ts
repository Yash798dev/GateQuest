import { Response } from 'express';
import prisma from '../config/database';
import { writeAudit } from '../services/security/events';
import config from '../config/env';
import { AuthRequest } from '../middleware/auth';
import { getLevelProgress, LEVEL_NAMES } from '../services/gamification';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function classifyVerification(status: string): {
  conflict: boolean;
  mta: boolean;
  alternate: boolean;
  requiresReview: boolean;
  hasIndependentCheck: boolean;
} {
  return {
    conflict: status.includes('conflict'),
    mta: status.includes('mta'),
    alternate: status.includes('alternate'),
    requiresReview: status.includes('requires_visual_or_specialist_review'),
    hasIndependentCheck: status.includes('independently')
  };
}

function safeUser(user: any) {
  if (!user) return null;
  const totalXp = user.progress?.totalXp ?? 0;
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    targetExamYear: user.targetExamYear,
    targetDepartment: user.targetDepartment,
    isAdmin: user.isAdmin,
    isActive: user.isActive,
    isVerified: user.isVerified,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    ...(user.progress !== undefined
      ? {
          progress: user.progress
            ? {
                totalXP: user.progress.totalXp,
                currentLevel: user.progress.currentLevel,
                levelName: LEVEL_NAMES[user.progress.currentLevel] ?? `Level ${user.progress.currentLevel}`,
                level: getLevelProgress(totalXp),
                currentStreak: user.progress.currentStreak,
                longestStreak: user.progress.longestStreak,
                questionsAnswered: user.progress.questionsAnswered,
                questionsCorrect: user.progress.questionsCorrect,
                mockTestsTaken: user.progress.mockTestsTaken
              }
            : null
        }
      : {})
  };
}

export const getAdminDashboard = async (_req: AuthRequest, res: Response) => {
  try {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      totalQuestions,
      totalAttempts,
      submittedMocks,
      totalBookmarks,
      totalNotes,
      xpAggregate,
      activeUserRows,
      answerKeys,
      sessions,
      recentAttempts,
      recentUsers,
      recentMocks,
      subjectCounts,
      subjects
    ] = await Promise.all([
      prisma.user.count(),
      prisma.question.count(),
      prisma.userQuestionAttempt.count({ where: { isSkipped: false } }),
      prisma.mockTest.count({ where: { status: 'submitted' } }),
      prisma.userBookmark.count(),
      prisma.userNote.count(),
      prisma.xpTransaction.aggregate({ _sum: { amount: true } }),
      prisma.userQuestionAttempt.findMany({
        where: { attemptedAt: { gte: weekAgo } },
        distinct: ['userId'],
        select: { userId: true }
      }),
      prisma.answerKey.findMany({
        select: { questionId: true, verificationStatus: true, isAlternate: true }
      }),
      prisma.session.findMany({
        select: {
          id: true,
          sessionNumber: true,
          paper: { select: { paperCode: true, exam: { select: { year: true } } } },
          _count: { select: { questions: true } }
        }
      }),
      prisma.userQuestionAttempt.findMany({
        where: { isSkipped: false },
        orderBy: { attemptedAt: 'desc' },
        take: 12,
        select: {
          id: true,
          isCorrect: true,
          marksObtained: true,
          practiceMode: true,
          attemptedAt: true,
          user: { select: { id: true, displayName: true, email: true } },
          question: {
            select: {
              questionNumber: true,
              type: true,
              subject: { select: { subjectName: true } }
            }
          }
        }
      }),
      prisma.user.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          email: true,
          fullName: true,
          displayName: true,
          isAdmin: true,
          isActive: true,
          createdAt: true
        }
      }),
      prisma.mockTest.findMany({
        orderBy: { startedAt: 'desc' },
        take: 6,
        select: {
          id: true,
          testName: true,
          status: true,
          totalQuestions: true,
          totalMarks: true,
          marksObtained: true,
          startedAt: true,
          submittedAt: true,
          user: { select: { id: true, displayName: true } }
        }
      }),
      prisma.question.groupBy({ by: ['subjectId'], _count: { _all: true } }),
      prisma.subject.findMany({ select: { id: true, subjectCode: true, subjectName: true } })
    ]);

    // ---- Content quality signals (derived from the real answer-key table) ----
    const questionFlags = new Map<string, { conflict: boolean; mta: boolean; alternate: boolean; requiresReview: boolean }>();
    const statusCounts = new Map<string, { rows: number; questions: Set<string> }>();
    for (const key of answerKeys) {
      if (!questionFlags.has(key.questionId)) {
        questionFlags.set(key.questionId, { conflict: false, mta: false, alternate: false, requiresReview: false });
      }
      const flags = questionFlags.get(key.questionId)!;
      const c = classifyVerification(key.verificationStatus || '');
      if (c.conflict) flags.conflict = true;
      if (c.mta) flags.mta = true;
      if (c.requiresReview) flags.requiresReview = true;
      if (key.isAlternate) flags.alternate = true;

      const label = key.verificationStatus || 'unknown';
      if (!statusCounts.has(label)) statusCounts.set(label, { rows: 0, questions: new Set() });
      const entry = statusCounts.get(label)!;
      entry.rows += 1;
      entry.questions.add(key.questionId);
    }

    let conflictQuestions = 0;
    let mtaQuestions = 0;
    let alternateQuestions = 0;
    let requiresReviewQuestions = 0;
    let flaggedQuestions = 0;
    for (const flags of questionFlags.values()) {
      if (flags.conflict) conflictQuestions += 1;
      if (flags.mta) mtaQuestions += 1;
      if (flags.alternate) alternateQuestions += 1;
      if (flags.requiresReview) requiresReviewQuestions += 1;
      if (flags.conflict || flags.mta || flags.requiresReview) flaggedQuestions += 1;
    }

    const byYearMap = new Map<number, { year: number; questions: number; sessions: number }>();
    for (const s of sessions) {
      const year = s.paper.exam.year;
      if (!byYearMap.has(year)) byYearMap.set(year, { year, questions: 0, sessions: 0 });
      const row = byYearMap.get(year)!;
      row.questions += s._count.questions;
      row.sessions += 1;
    }

    const subjectById = new Map(subjects.map(s => [s.id, s]));
    const topSubjects = subjectCounts
      .map(c => ({
        subjectCode: subjectById.get(c.subjectId)?.subjectCode ?? '',
        subjectName: subjectById.get(c.subjectId)?.subjectName ?? 'Unclassified',
        questionCount: c._count._all
      }))
      .sort((a, b) => b.questionCount - a.questionCount);

    return res.json({
      stats: {
        totalUsers,
        activeUsers7d: activeUserRows.length,
        totalQuestions,
        totalAttempts,
        submittedMocks,
        totalBookmarks,
        totalNotes,
        totalXpAwarded: xpAggregate._sum.amount ?? 0
      },
      contentQuality: {
        answerKeyRows: answerKeys.length,
        questionsWithKeys: questionFlags.size,
        questionsMissingKeys: totalQuestions - questionFlags.size,
        conflictQuestions,
        mtaQuestions,
        alternateQuestions,
        requiresReviewQuestions,
        flaggedQuestions,
        verificationBreakdown: Array.from(statusCounts.entries())
          .map(([status, v]) => ({ status, keyRows: v.rows, questionCount: v.questions.size }))
          .sort((a, b) => b.questionCount - a.questionCount)
      },
      questionsByYear: Array.from(byYearMap.values()).sort((a, b) => b.year - a.year),
      questionsBySubject: topSubjects,
      recentAttempts: recentAttempts.map(a => ({
        id: a.id,
        isCorrect: a.isCorrect,
        marksObtained: a.marksObtained,
        practiceMode: a.practiceMode,
        attemptedAt: a.attemptedAt,
        user: a.user,
        question: a.question
      })),
      recentUsers,
      recentMocks
    });
  } catch (error) {
    console.error('Error fetching admin dashboard:', error);
    return res.status(500).json({ error: 'Failed to fetch dashboard data' });
  }
};

export const getAllUsers = async (req: AuthRequest, res: Response) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const search = typeof req.query.query === 'string' ? req.query.query.trim() : '';

    const where: any = search
      ? {
          OR: [
            { email: { contains: search, mode: 'insensitive' } },
            { fullName: { contains: search, mode: 'insensitive' } },
            { displayName: { contains: search, mode: 'insensitive' } }
          ]
        }
      : {};

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        include: {
          progress: true,
          _count: { select: { questionAttempts: true, bookmarks: true, notes: true, mockTests: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset
      }),
      prisma.user.count({ where })
    ]);

    return res.json({
      users: users.map(u => {
        const shaped = safeUser(u);
        return {
          ...shaped,
          counts: {
            attempts: (u as any)._count.questionAttempts,
            bookmarks: (u as any)._count.bookmarks,
            notes: (u as any)._count.notes,
            mockTests: (u as any)._count.mockTests
          }
        };
      }),
      total,
      limit,
      offset
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    return res.status(500).json({ error: 'Failed to fetch users' });
  }
};

export const getUserDetails = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.userId },
      include: {
        progress: true,
        questionAttempts: {
          orderBy: { attemptedAt: 'desc' },
          take: 20,
          select: {
            id: true,
            isCorrect: true,
            marksObtained: true,
            practiceMode: true,
            timeTakenSeconds: true,
            attemptedAt: true,
            question: {
              select: {
                id: true,
                questionNumber: true,
                type: true,
                subject: { select: { subjectName: true } },
                topic: { select: { topicName: true } }
              }
            }
          }
        },
        achievements: { orderBy: { earnedAt: 'desc' } },
        mockTests: {
          orderBy: { startedAt: 'desc' },
          take: 10,
          select: {
            id: true,
            testName: true,
            status: true,
            marksObtained: true,
            totalMarks: true,
            totalQuestions: true,
            startedAt: true,
            submittedAt: true
          }
        }
      }
    });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const { questionAttempts, ...rest } = user as any;
    return res.json({
      user: safeUser(rest),
      recentAttempts: questionAttempts,
      achievements: rest.achievements,
      mockTests: rest.mockTests
    });
  } catch (error) {
    console.error('Error fetching user details:', error);
    return res.status(500).json({ error: 'Failed to fetch user details' });
  }
};

export const updateUser = async (req: AuthRequest, res: Response) => {
  try {
    const { userId } = req.params;
    const { isAdmin, isActive } = req.body || {};
    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) return res.status(404).json({ error: 'User not found' });

    const data: any = {};
    if (isAdmin !== undefined) {
      if (userId === req.userId && isAdmin === false) {
        return res.status(400).json({ error: 'You cannot remove your own administrator access' });
      }
      data.isAdmin = Boolean(isAdmin);
    }
    if (isActive !== undefined) {
      if (userId === req.userId && isActive === false) {
        return res.status(400).json({ error: 'You cannot deactivate your own account' });
      }
      data.isActive = Boolean(isActive);
    }
    if (Object.keys(data).length === 0) {
      return res.status(400).json({ error: 'Provide isAdmin and/or isActive to update' });
    }

    const updated = await prisma.user.update({ where: { id: userId }, data, include: { progress: true } });
    await writeAudit({
      actorUserId: req.userId!,
      targetUserId: userId,
      action: 'ADMIN_USER_UPDATED',
      resourceType: 'user',
      resourceId: userId,
      metadata: { before: { isAdmin: existing.isAdmin, isActive: existing.isActive }, changes: data }
    });
    return res.json({ user: safeUser(updated) });
  } catch (error) {
    console.error('Error updating user:', error);
    return res.status(500).json({ error: 'Failed to update user' });
  }
};

export const getSystemHealth = async (_req: AuthRequest, res: Response) => {
  try {
    const started = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - started;

    const [questionsCount, usersCount, attemptsCount, mockTestsCount] = await Promise.all([
      prisma.question.count(),
      prisma.user.count(),
      prisma.userQuestionAttempt.count(),
      prisma.mockTest.count()
    ]);

    const key = (config.openaiApiKey || '').trim();
    const llmConfigured = key.startsWith('sk-') && !key.toLowerCase().includes('your-') && key.length > 20;
    const memory = process.memoryUsage();

    return res.json({
      status: 'healthy',
      database: 'connected',
      dbLatencyMs,
      counts: {
        questions: questionsCount,
        users: usersCount,
        attempts: attemptsCount,
        mockTests: mockTestsCount
      },
      runtime: {
        nodeVersion: process.version,
        environment: config.nodeEnv,
        uptimeSeconds: Math.round(process.uptime()),
        memoryUsedMb: round2(memory.heapUsed / (1024 * 1024)),
        memoryTotalMb: round2(memory.rss / (1024 * 1024))
      },
      services: {
        tutorLlmConfigured: llmConfigured,
        tutorMode: llmConfigured ? 'llm_with_retrieval' : 'retrieval_only'
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Health check failed:', error);
    return res.status(500).json({
      status: 'unhealthy',
      database: 'disconnected',
      error: 'Database connection failed'
    });
  }
};

export const getImportStatus = async (_req: AuthRequest, res: Response) => {
  try {
    const [
      totalQuestions,
      questions,
      answerKeys,
      diagrams,
      sourceDocuments,
      missingExplanation,
      missingOptionExplanations,
      diagramDescriptionCount,
      diagramFileCount
    ] = await Promise.all([
      prisma.question.count(),
      prisma.question.findMany({
        select: {
          id: true,
          type: true,
          marks: true,
          difficulty: true,
          session: {
            select: {
              sessionNumber: true,
              paper: { select: { paperCode: true, exam: { select: { year: true } } } }
            }
          }
        }
      }),
      prisma.answerKey.findMany({
        select: { questionId: true, verificationStatus: true, isAlternate: true, answer: true }
      }),
      prisma.diagram.count(),
      prisma.sourceDocument.count(),
      prisma.question.count({ where: { explanation: { is: null } } }),
      prisma.question.count({
        where: { type: { in: ['MCQ', 'MSQ'] }, optionExplanations: { none: {} } }
      }),
      prisma.diagram.count({ where: { description: { not: null } } }),
      prisma.diagram.count({ where: { filePath: { not: null } } })
    ]);

    const byYearMap = new Map<number, { year: number; questions: number; sessions: Set<string> }>();
    const typeMap = new Map<string, number>();
    const difficultyMap = new Map<string, number>();
    const marksMap = new Map<number, number>();
    for (const q of questions) {
      const year = q.session.paper.exam.year;
      if (!byYearMap.has(year)) byYearMap.set(year, { year, questions: 0, sessions: new Set() });
      const y = byYearMap.get(year)!;
      y.questions += 1;
      y.sessions.add(`${q.session.paper.paperCode}-${q.session.sessionNumber}`);
      typeMap.set(q.type, (typeMap.get(q.type) ?? 0) + 1);
      difficultyMap.set(q.difficulty, (difficultyMap.get(q.difficulty) ?? 0) + 1);
      marksMap.set(q.marks, (marksMap.get(q.marks) ?? 0) + 1);
    }

    const questionsWithKeys = new Set(answerKeys.map(k => k.questionId));
    const statusMap = new Map<string, { keyRows: number; questionIds: Set<string> }>();
    const flagSets = {
      conflict: new Set<string>(),
      mta: new Set<string>(),
      alternate: new Set<string>(),
      requiresReview: new Set<string>(),
      independentCheck: new Set<string>()
    };
    for (const key of answerKeys) {
      const label = key.verificationStatus || 'unknown';
      if (!statusMap.has(label)) statusMap.set(label, { keyRows: 0, questionIds: new Set() });
      const row = statusMap.get(label)!;
      row.keyRows += 1;
      row.questionIds.add(key.questionId);
      const c = classifyVerification(label);
      if (c.conflict) flagSets.conflict.add(key.questionId);
      if (c.mta) flagSets.mta.add(key.questionId);
      if (c.requiresReview) flagSets.requiresReview.add(key.questionId);
      if (c.hasIndependentCheck) flagSets.independentCheck.add(key.questionId);
      if (key.isAlternate) flagSets.alternate.add(key.questionId);
    }

    return res.json({
      totalQuestions,
      questionsByYear: Array.from(byYearMap.values())
        .map(y => ({ year: y.year, questions: y.questions, sessions: y.sessions.size }))
        .sort((a, b) => b.year - a.year),
      byType: Array.from(typeMap.entries()).map(([value, count]) => ({ value, count })),
      byDifficulty: Array.from(difficultyMap.entries()).map(([value, count]) => ({ value, count })),
      byMarks: Array.from(marksMap.entries()).map(([value, count]) => ({ value, count })).sort((a, b) => a.value - b.value),
      answerKeys: {
        totalRows: answerKeys.length,
        questionsWithKeys: questionsWithKeys.size,
        questionsMissingKeys: totalQuestions - questionsWithKeys.size,
        alternateKeyRows: answerKeys.filter(k => k.isAlternate).length,
        conflictQuestions: flagSets.conflict.size,
        mtaQuestions: flagSets.mta.size,
        alternateQuestions: flagSets.alternate.size,
        requiresReviewQuestions: flagSets.requiresReview.size,
        independentlyCheckedQuestions: flagSets.independentCheck.size,
        verificationBreakdown: Array.from(statusMap.entries())
          .map(([status, v]) => ({ status, keyRows: v.keyRows, questionCount: v.questionIds.size }))
          .sort((a, b) => b.questionCount - a.questionCount)
      },
      explanations: {
        total: totalQuestions - missingExplanation,
        missing: missingExplanation,
        mcqMsqMissingOptionExplanations: missingOptionExplanations
      },
      diagrams: {
        total: diagrams,
        withDescription: diagramDescriptionCount,
        withoutDescription: diagrams - diagramDescriptionCount,
        withFile: diagramFileCount,
        note: diagramFileCount === 0 && diagrams > 0 ? 'Diagrams are stored as text descriptions only; no image files are attached.' : null
      },
      sourceDocuments,
      datasetNote: 'The CLI import pipeline (Data/*.json → npm run import) is the source of truth for dataset changes. This page reports live database state only.'
    });
  } catch (error) {
    console.error('Error fetching import status:', error);
    return res.status(500).json({ error: 'Failed to fetch import status' });
  }
};

const FLAGGED_OR: any[] = [
  { answerKeys: { some: { verificationStatus: { contains: 'conflict', mode: 'insensitive' } } } },
  { answerKeys: { some: { verificationStatus: { contains: 'mta', mode: 'insensitive' } } } },
  { answerKeys: { some: { verificationStatus: { contains: 'requires_visual', mode: 'insensitive' } } } },
  { answerKeys: { some: { isAlternate: true } } }
];

export const getQualityQuestions = async (req: AuthRequest, res: Response) => {
  try {
    const flag = String(req.query.flag || 'all_flagged');
    const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
    const year = req.query.year ? Number(req.query.year) : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    let where: any = {};
    switch (flag) {
      case 'conflict':
        where = { answerKeys: { some: { verificationStatus: { contains: 'conflict', mode: 'insensitive' } } } };
        break;
      case 'mta':
        where = { answerKeys: { some: { verificationStatus: { contains: 'mta', mode: 'insensitive' } } } };
        break;
      case 'alternate':
        where = { answerKeys: { some: { isAlternate: true } } };
        break;
      case 'requires_review':
        where = { answerKeys: { some: { verificationStatus: { contains: 'requires_visual', mode: 'insensitive' } } } };
        break;
      case 'missing_explanation':
        where = { explanation: { is: null } };
        break;
      case 'missing_key':
        where = { answerKeys: { none: {} } };
        break;
      case 'diagram_no_file':
        where = { diagram: { is: { filePath: null } } };
        break;
      case 'all_flagged':
      default:
        where = { OR: FLAGGED_OR };
        break;
    }

    const and: any[] = [where];
    if (year && Number.isFinite(year)) and.push({ session: { paper: { exam: { year } } } });
    if (query) {
      and.push({
        OR: [
          { questionText: { contains: query, mode: 'insensitive' } },
          { subject: { subjectName: { contains: query, mode: 'insensitive' } } },
          { topic: { topicName: { contains: query, mode: 'insensitive' } } }
        ]
      });
    }
    const finalWhere = { AND: and };

    const [questions, total] = await Promise.all([
      prisma.question.findMany({
        where: finalWhere,
        include: {
          subject: { select: { subjectCode: true, subjectName: true } },
          topic: { select: { topicCode: true, topicName: true } },
          session: {
            select: {
              sessionNumber: true,
              paper: { select: { paperCode: true, exam: { select: { year: true } } } }
            }
          },
          answerKeys: { orderBy: [{ isAlternate: 'asc' }, { answer: 'asc' }] },
          explanation: true,
          optionExplanations: { orderBy: { optionLabel: 'asc' } },
          diagram: true,
          _count: { select: { options: true } }
        },
        orderBy: [
          { session: { paper: { exam: { year: 'desc' } } } },
          { session: { sessionNumber: 'asc' } },
          { questionNumber: 'asc' }
        ],
        take: limit,
        skip: offset
      }),
      prisma.question.count({ where: finalWhere })
    ]);

    return res.json({
      flag,
      total,
      limit,
      offset,
      questions: questions.map(q => ({
        id: q.id,
        year: q.session.paper.exam.year,
        paperCode: q.session.paper.paperCode,
        sessionNumber: q.session.sessionNumber,
        questionNumber: q.questionNumber,
        section: q.section,
        type: q.type,
        marks: q.marks,
        difficulty: q.difficulty,
        questionText: q.questionText,
        subjectName: q.subject?.subjectName ?? null,
        topicName: q.topic?.topicName ?? null,
        answerKeys: q.answerKeys.map(k => ({
          answer: k.answer,
          isAlternate: k.isAlternate,
          verificationStatus: k.verificationStatus
        })),
        hasExplanation: Boolean(q.explanation?.explanationText),
        optionExplanationCount: q.optionExplanations.length,
        optionCount: q._count.options,
        explanationExcerpt: q.explanation?.explanationText ? q.explanation.explanationText.slice(0, 260) : null,
        diagramDescription: q.diagram?.description ?? null
      }))
    });
  } catch (error) {
    console.error('Error fetching quality questions:', error);
    return res.status(500).json({ error: 'Failed to fetch quality review queue' });
  }
};

// ---------------- Dataset validation (dry-run, no writes) ----------------

const NAT_VALUE_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const NAT_RANGE_RE = /^-?(\d+(\.\d+)?([eE][+-]?\d+)?)\s*-\s*(-?(\d+(\.\d+)?([eE][+-]?\d+)?))$/;
const LABELS = ['A', 'B', 'C', 'D'];

interface ValidationIssue {
  index: number;
  questionNumber: number | string | null;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

function validateDatasetPayload(rawQuestions: any[]) {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const seen = new Map<string, number>();
  let mcq = 0;
  let msq = 0;
  let nat = 0;
  let totalMarks = 0;

  const addError = (index: number, q: any, field: string, message: string) => {
    errors.push({ index, questionNumber: q?.question_number ?? null, field, message, severity: 'error' });
  };
  const addWarning = (index: number, q: any, field: string, message: string) => {
    warnings.push({ index, questionNumber: q?.question_number ?? null, field, message, severity: 'warning' });
  };

  rawQuestions.forEach((q, index) => {
    if (!q || typeof q !== 'object' || Array.isArray(q)) {
      addError(index, null, '$', 'Question entry must be an object');
      return;
    }

    if (!Number.isInteger(q.year) || q.year < 2021 || q.year > 2035) addError(index, q, 'year', 'year must be an integer between 2021 and 2035');
    if (typeof q.department !== 'string' || !q.department.trim()) addError(index, q, 'department', 'department must be a non-empty string');
    if (q.paper !== undefined && (typeof q.paper !== 'string' || !q.paper.trim())) addError(index, q, 'paper', 'paper must be a non-empty string');
    if (q.paper === undefined) addError(index, q, 'paper', 'paper is required');
    if (!Number.isInteger(q.session) || q.session < 1) addError(index, q, 'session', 'session must be a positive integer');
    if (!Number.isInteger(q.question_number) || q.question_number < 1) addError(index, q, 'question_number', 'question_number must be a positive integer');
    if (!['GA', 'CS', 'CS-1', 'CS-2'].includes(q.section)) addError(index, q, 'section', 'section must be one of GA, CS, CS-1, CS-2');
    if (!['MCQ', 'MSQ', 'NAT'].includes(q.type)) addError(index, q, 'type', 'type must be MCQ, MSQ or NAT');
    if (![1, 2].includes(q.marks)) addError(index, q, 'marks', 'marks must be 1 or 2');
    if (typeof q.question !== 'string' || q.question.trim().length < 5) addError(index, q, 'question', 'question text is required');
    if (typeof q.subject !== 'string' || !q.subject.trim()) addError(index, q, 'subject', 'subject is required');
    if (typeof q.topic !== 'string' || !q.topic.trim()) addError(index, q, 'topic', 'topic is required');
    if (!['Easy', 'Medium', 'Hard'].includes(q.difficulty)) addError(index, q, 'difficulty', 'difficulty must be Easy, Medium or Hard');
    if (typeof q.verification !== 'string' || !q.verification.trim()) addWarning(index, q, 'verification', 'verification status is missing');
    if (typeof q.explanation !== 'string' || !q.explanation.trim()) addWarning(index, q, 'explanation', 'explanation is missing');
    if (q.verification && String(q.verification).includes('conflict')) {
      addWarning(index, q, 'verification', 'answer key conflict flag: requires manual review before publishing');
    }
    if (q.verification && String(q.verification).includes('requires_visual')) {
      addWarning(index, q, 'verification', 'flagged as requiring visual or specialist review');
    }

    if (Number.isInteger(q.marks)) totalMarks += q.marks;

    if (Number.isInteger(q.year) && q.department && q.paper && q.session && q.question_number) {
      // Source papers restart numbering per section (e.g. GA Q1–10 then CS-1 Q1…),
      // so the section is part of a raw question's identity.
      const key = `${q.year}|${q.department}|${q.paper}|${q.session}|${q.section ?? ''}|${q.question_number}`;
      if (seen.has(key)) {
        addError(index, q, 'question_number', `Duplicate question identity ${key} (first seen at index ${seen.get(key)})`);
      } else {
        seen.set(key, index);
      }
    }

    const answers = q.correct_answer;
    const hasNatRange = q.type === 'NAT' && typeof q.accepted_min === 'number' && Number.isFinite(q.accepted_min) && typeof q.accepted_max === 'number' && Number.isFinite(q.accepted_max);
    if (q.type === 'NAT') {
      const hasArrayAnswers = Array.isArray(answers) && answers.length > 0;
      if (!hasNatRange && !hasArrayAnswers) {
        addError(index, q, 'correct_answer', 'NAT requires a non-empty correct_answer array or numeric accepted_min/accepted_max');
      }
      if (hasNatRange && q.accepted_min > q.accepted_max) {
        addError(index, q, 'accepted_min', 'accepted_min must not be greater than accepted_max');
      }
    } else if (!Array.isArray(answers) || answers.length === 0) {
      addError(index, q, 'correct_answer', 'correct_answer must be a non-empty array');
    }
    const alternates = q.alternate_correct_answer;
    if (alternates !== undefined && alternates !== null && !Array.isArray(alternates)) {
      addError(index, q, 'alternate_correct_answer', 'alternate_correct_answer must be an array when present');
    }

    if (q.type === 'MCQ' || q.type === 'MSQ') {
      if (!q.options || typeof q.options !== 'object' || Array.isArray(q.options)) {
        addError(index, q, 'options', `${q.type} requires an options object`);
      } else {
        for (const label of LABELS) {
          if (typeof q.options[label] !== 'string' || !q.options[label].trim()) {
            addError(index, q, `options.${label}`, `Option ${label} is missing or empty`);
          }
        }
      }
      if (Array.isArray(answers)) {
        const unique = new Set<string>(answers);
        if (unique.size !== answers.length) addError(index, q, 'correct_answer', 'correct_answer contains duplicate labels');
        const hasMta = answers.includes('MTA');
        if (hasMta && q.type !== 'MCQ') addError(index, q, 'correct_answer', 'MTA is only valid for MCQ');
        if (hasMta && answers.length > 1) addError(index, q, 'correct_answer', 'MTA must not be combined with option labels');
        for (const a of answers) {
          if (typeof a !== 'string' || !(LABELS.includes(a) || a === 'MTA')) addError(index, q, 'correct_answer', `Invalid option label: ${JSON.stringify(a)}`);
        }
        if (q.type === 'MCQ' && !hasMta && unique.size !== 1) addError(index, q, 'correct_answer', 'MCQ must have exactly one correct option (or MTA)');
        if (q.type === 'MSQ' && hasMta) addError(index, q, 'correct_answer', 'MSQ cannot use MTA');
      }
      if (Array.isArray(alternates)) {
        for (const a of alternates) {
          if (typeof a !== 'string' || !LABELS.includes(a)) addError(index, q, 'alternate_correct_answer', `Invalid alternate label: ${JSON.stringify(a)}`);
        }
        if (q.type === 'MCQ' && new Set(alternates).size > 1) {
          addError(index, q, 'alternate_correct_answer', 'MCQ may define at most one alternate option');
        }
      }
      if (q.type === 'MCQ' && (!q.why_others_are_wrong || typeof q.why_others_are_wrong !== 'object')) {
        addWarning(index, q, 'why_others_are_wrong', 'MCQ has no per-option explanations');
      }
      if (q.type === 'MCQ') mcq += 1;
      else msq += 1;
    } else if (q.type === 'NAT') {
      nat += 1;
      if (Array.isArray(answers)) {
        for (const a of answers) {
          if (typeof a !== 'string' || (!NAT_VALUE_RE.test(a.trim()) && !NAT_RANGE_RE.test(a.trim()))) {
            addError(index, q, 'correct_answer', `NAT key must be numeric or a numeric range: ${JSON.stringify(a)}`);
          }
        }
      }
      if (Array.isArray(alternates)) {
        for (const a of alternates) {
          if (typeof a !== 'string' || (!NAT_VALUE_RE.test(a.trim()) && !NAT_RANGE_RE.test(a.trim()))) {
            addError(index, q, 'alternate_correct_answer', `NAT alternate key must be numeric or a numeric range: ${JSON.stringify(a)}`);
          }
        }
      }
      if (q.options && typeof q.options === 'object' && Object.keys(q.options).length > 0) {
        addWarning(index, q, 'options', 'NAT question has options; options are ignored for NAT grading');
      }
    }

    if (q.diagram !== undefined && q.diagram !== null && typeof q.diagram !== 'object' && typeof q.diagram !== 'string') {
      addError(index, q, 'diagram', 'diagram must be null, a description string, or an object');
    }
  });

  const errorCountByField: Record<string, number> = {};
  for (const e of errors) errorCountByField[e.field] = (errorCountByField[e.field] ?? 0) + 1;

  return {
    valid: errors.length === 0,
    summary: {
      totalQuestions: rawQuestions.length,
      byType: { MCQ: mcq, MSQ: msq, NAT: nat },
      totalMarks,
      uniqueQuestionIdentities: seen.size,
      errorCount: errors.length,
      warningCount: warnings.length,
      errorCountByField
    },
    errors: errors.slice(0, 200),
    warnings: warnings.slice(0, 200),
    truncated: errors.length > 200 || warnings.length > 200,
    note: 'Dry-run validation only. Nothing was written to the database. If valid, save the file under Data/ and run the CLI import pipeline.'
  };
}

export const validateDataset = async (req: AuthRequest, res: Response) => {
  try {
    let questions: any;
    if (Array.isArray(req.body)) questions = req.body;
    else if (Array.isArray(req.body?.dataset)) questions = req.body.dataset;
    else if (Array.isArray(req.body?.questions)) questions = req.body.questions;

    if (!Array.isArray(questions)) {
      return res.status(400).json({ error: 'Send a JSON array of questions (or { "questions": [...] }) in the request body' });
    }
    if (questions.length === 0) {
      return res.status(400).json({ error: 'The dataset array is empty' });
    }
    if (questions.length > 2000) {
      return res.status(400).json({ error: 'Datasets larger than 2000 questions are not accepted through the browser validator' });
    }
    return res.json(validateDatasetPayload(questions));
  } catch (error) {
    console.error('Error validating dataset:', error);
    return res.status(500).json({ error: 'Failed to validate dataset' });
  }
};
