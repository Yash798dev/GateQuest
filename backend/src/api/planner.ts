import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { departmentOf, inDepartment } from '../services/department';
import { getLatestAttemptsByQuestion } from '../services/questionService';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TASK_TYPES = ['study', 'practice', 'revision', 'mock', 'notes'];

function isValidDateKey(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function defaultPlan(user: { targetExamYear: number | null }) {
  return {
    targetExamYear: user.targetExamYear,
    dailyMinutes: 60,
    weeklyHours: 10,
    preferredSubjects: [] as string[]
  };
}

export const getPlanner = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const [user, plan, tasks] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { targetExamYear: true } }),
      prisma.studyPlan.findUnique({ where: { userId } }),
      prisma.studyTask.findMany({ where: { userId }, orderBy: [{ scheduledDate: 'asc' }, { createdAt: 'asc' }] })
    ]);
    return res.json({
      plan: plan
        ? {
            targetExamYear: plan.targetExamYear,
            dailyMinutes: plan.dailyMinutes,
            weeklyHours: plan.weeklyHours,
            preferredSubjects: plan.preferredSubjects
          }
        : defaultPlan(user ?? { targetExamYear: null }),
      hasSavedPlan: Boolean(plan),
      tasks
    });
  } catch (error) {
    console.error('Error fetching planner:', error);
    return res.status(500).json({ error: 'Failed to fetch study planner' });
  }
};

export const savePlanSettings = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { targetExamYear, dailyMinutes, weeklyHours, preferredSubjects } = req.body || {};

    const daily = Number(dailyMinutes);
    const weekly = Number(weeklyHours);
    if (!Number.isFinite(daily) || daily < 10 || daily > 720) {
      return res.status(400).json({ error: 'Daily study time must be between 10 and 720 minutes' });
    }
    if (!Number.isFinite(weekly) || weekly < 1 || weekly > 80) {
      return res.status(400).json({ error: 'Weekly target must be between 1 and 80 hours' });
    }
    const year = targetExamYear === null || targetExamYear === undefined || targetExamYear === '' ? null : Number(targetExamYear);
    if (year !== null && (!Number.isInteger(year) || year < 2024 || year > 2040)) {
      return res.status(400).json({ error: 'Target exam year must be a valid year between 2024 and 2040' });
    }
    const subjects: string[] = Array.isArray(preferredSubjects)
      ? Array.from(new Set(preferredSubjects.filter((s: any) => typeof s === 'string' && s.trim()).map((s: string) => s.trim()))).slice(0, 20)
      : [];

    const plan = await prisma.studyPlan.upsert({
      where: { userId },
      update: { targetExamYear: year, dailyMinutes: Math.round(daily), weeklyHours: Math.round(weekly), preferredSubjects: subjects },
      create: { userId, targetExamYear: year, dailyMinutes: Math.round(daily), weeklyHours: Math.round(weekly), preferredSubjects: subjects }
    });
    if (year !== null) {
      await prisma.user.update({ where: { id: userId }, data: { targetExamYear: year } });
    }
    return res.json({
      plan: {
        targetExamYear: plan.targetExamYear,
        dailyMinutes: plan.dailyMinutes,
        weeklyHours: plan.weeklyHours,
        preferredSubjects: plan.preferredSubjects
      }
    });
  } catch (error) {
    console.error('Error saving planner settings:', error);
    return res.status(500).json({ error: 'Failed to save study plan' });
  }
};

export const createTask = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 160) : '';
    const scheduledDate = String(req.body?.scheduledDate || '');
    const subjectName = typeof req.body?.subjectName === 'string' && req.body.subjectName.trim() ? req.body.subjectName.trim().slice(0, 120) : null;
    const taskType = TASK_TYPES.includes(req.body?.taskType) ? req.body.taskType : 'study';
    const durationMinutes = Math.min(600, Math.max(5, Math.round(Number(req.body?.durationMinutes) || 45)));

    if (!title) return res.status(400).json({ error: 'Task title is required' });
    if (!isValidDateKey(scheduledDate)) return res.status(400).json({ error: 'scheduledDate must be a valid YYYY-MM-DD date' });

    const task = await prisma.studyTask.create({
      data: { userId, title, scheduledDate, subjectName, taskType, durationMinutes }
    });
    return res.status(201).json(task);
  } catch (error) {
    console.error('Error creating planner task:', error);
    return res.status(500).json({ error: 'Failed to create task' });
  }
};

export const updateTask = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const existing = await prisma.studyTask.findFirst({ where: { id, userId } });
    if (!existing) return res.status(404).json({ error: 'Task not found' });

    const data: any = {};
    if (req.body?.title !== undefined) {
      const title = String(req.body.title).trim().slice(0, 160);
      if (!title) return res.status(400).json({ error: 'Task title cannot be empty' });
      data.title = title;
    }
    if (req.body?.scheduledDate !== undefined) {
      const date = String(req.body.scheduledDate);
      if (!isValidDateKey(date)) return res.status(400).json({ error: 'scheduledDate must be a valid YYYY-MM-DD date' });
      data.scheduledDate = date;
    }
    if (req.body?.durationMinutes !== undefined) {
      data.durationMinutes = Math.min(600, Math.max(5, Math.round(Number(req.body.durationMinutes) || existing.durationMinutes)));
    }
    if (req.body?.subjectName !== undefined) {
      data.subjectName = req.body.subjectName ? String(req.body.subjectName).trim().slice(0, 120) : null;
    }
    if (req.body?.taskType !== undefined) {
      data.taskType = TASK_TYPES.includes(req.body.taskType) ? req.body.taskType : existing.taskType;
    }
    if (req.body?.completed !== undefined) {
      data.completed = Boolean(req.body.completed);
      data.completedAt = req.body.completed ? new Date() : null;
    }

    const task = await prisma.studyTask.update({ where: { id: existing.id }, data });
    return res.json(task);
  } catch (error) {
    console.error('Error updating planner task:', error);
    return res.status(500).json({ error: 'Failed to update task' });
  }
};

export const deleteTask = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const result = await prisma.studyTask.deleteMany({ where: { id, userId } });
    if (result.count === 0) return res.status(404).json({ error: 'Task not found' });
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting planner task:', error);
    return res.status(500).json({ error: 'Failed to delete task' });
  }
};

/** Deterministic, data-backed planner suggestions. No AI or fabricated progress is used. */
export const getSuggestions = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const department = departmentOf(req);
    const scope = inDepartment(department);
    const [subjects, topics, questions, attempts, bookmarks, progress] = await Promise.all([
      prisma.subject.findMany({ where: { questions: { some: scope } }, select: { id: true, subjectCode: true, subjectName: true } }),
      prisma.topic.findMany({ where: { questions: { some: scope } }, select: { id: true, topicCode: true, topicName: true, subjectId: true } }),
      prisma.question.findMany({ where: scope, select: { id: true, subjectId: true, topicId: true } }),
      prisma.userQuestionAttempt.findMany({
        where: { userId, isSkipped: false, question: scope },
        select: { questionId: true, isCorrect: true, practiceMode: true }
      }),
      prisma.userBookmark.findMany({ where: { userId }, select: { questionId: true } }),
      prisma.userProgress.findUnique({ where: { userId } })
    ]);

    const latest = await getLatestAttemptsByQuestion(userId, department);
    const ownIds = new Set(questions.map(q => q.id));
    const bookmarksCount = bookmarks.filter(b => ownIds.has(b.questionId)).length;
    const subjectNameById = new Map(subjects.map(s => [s.id, s.subjectName]));
    const topicById = new Map(topics.map(t => [t.id, t]));

    const subjectTotals = new Map<string, { total: number; attempted: number; correct: number }>();
    for (const q of questions) {
      if (!subjectTotals.has(q.subjectId)) subjectTotals.set(q.subjectId, { total: 0, attempted: 0, correct: 0 });
      const row = subjectTotals.get(q.subjectId)!;
      row.total += 1;
      const last = latest.get(q.id);
      if (last) {
        row.attempted += 1;
        if (last.isCorrect) row.correct += 1;
      }
    }

    interface Suggestion {
      id: string;
      title: string;
      reason: string;
      subjectName: string | null;
      topicCode: string | null;
      taskType: string;
      durationMinutes: number;
      priority: number;
      actionMode: string;
    }
    const suggestions: Suggestion[] = [];

    // 1. Weak topics from actual attempt history.
    const topicStats = new Map<string, { total: number; correct: number }>();
    for (const attempt of attempts) {
      const q = questions.find(item => item.id === attempt.questionId);
      if (!q) continue;
      if (!topicStats.has(q.topicId)) topicStats.set(q.topicId, { total: 0, correct: 0 });
      const row = topicStats.get(q.topicId)!;
      row.total += 1;
      if (attempt.isCorrect) row.correct += 1;
    }
    const weakTopics = Array.from(topicStats.entries())
      .filter(([, s]) => s.total >= 2 && s.correct / s.total < 0.7)
      .map(([topicId, s]) => ({ topicId, accuracy: Math.round((s.correct / s.total) * 100), total: s.total }))
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 3);
    for (const weak of weakTopics) {
      const topic = topicById.get(weak.topicId);
      const subjectName = topic ? subjectNameById.get(topic.subjectId) ?? null : null;
      if (!topic) continue;
      suggestions.push({
        id: `weak:${topic.topicCode}`,
        title: `Revise ${topic.topicName}`,
        reason: `${weak.accuracy}% accuracy across ${weak.total} attempts. Targeted revision can lift this topic.`,
        subjectName,
        topicCode: topic.topicCode,
        taskType: 'revision',
        durationMinutes: 45,
        priority: 0,
        actionMode: 'revision'
      });
    }

    // 2. Preferred subjects that still have unattempted questions.
    const plan = await prisma.studyPlan.findUnique({ where: { userId } });
    const preferred = plan?.preferredSubjects ?? [];
    for (const subjectName of preferred) {
      const subject = subjects.find(s => s.subjectName === subjectName || s.subjectCode === subjectName);
      if (!subject) continue;
      const stat = subjectTotals.get(subject.id);
      if (!stat) continue;
      const coverage = stat.total > 0 ? Math.round((stat.attempted / stat.total) * 100) : 0;
      if (coverage < 60) {
        suggestions.push({
          id: `preferred:${subject.subjectCode}`,
          title: `Practice ${subject.subjectName}`,
          reason: `${stat.attempted} of ${stat.total} questions attempted (${coverage}% coverage).`,
          subjectName: subject.subjectName,
          topicCode: null,
          taskType: 'practice',
          durationMinutes: 45,
          priority: 1,
          actionMode: 'subject'
        });
      }
    }

    // 3. Large, untouched subjects (excluding General Aptitude umbrella noise).
    const untouched = subjects
      .map(subject => ({ subject, stat: subjectTotals.get(subject.id) }))
      .filter(x => x.stat && x.stat.attempted === 0 && x.stat.total >= 8 && !preferred.includes(x.subject.subjectName))
      .sort((a, b) => (b.stat!.total - a.stat!.total))
      .slice(0, 3);
    for (const { subject, stat } of untouched) {
      suggestions.push({
        id: `untouched:${subject.subjectCode}`,
        title: `Start ${subject.subjectName}`,
        reason: `No questions attempted yet in this subject (${stat!.total} available PYQs).`,
        subjectName: subject.subjectName,
        topicCode: null,
        taskType: 'practice',
        durationMinutes: 40,
        priority: 2,
        actionMode: 'subject'
      });
    }

    // 4. Exam practice and revision hygiene.
    if ((progress?.mockTestsTaken ?? 0) === 0) {
      suggestions.push({
        id: 'first_mock',
        title: 'Take your first mock test',
        reason: 'Simulate exam timing with a previous-year paper session.',
        subjectName: null,
        topicCode: null,
        taskType: 'mock',
        durationMinutes: 180,
        priority: 1,
        actionMode: 'mock'
      });
    }
    if (bookmarksCount > 0) {
      suggestions.push({
        id: 'review_bookmarks',
        title: 'Review your bookmarked questions',
        reason: `${bookmarksCount} saved question${bookmarksCount === 1 ? '' : 's'} waiting in your revision list.`,
        subjectName: null,
        topicCode: null,
        taskType: 'revision',
        durationMinutes: 30,
        priority: 2,
        actionMode: 'revision'
      });
    }

    suggestions.sort((a, b) => a.priority - b.priority);
    return res.json({ suggestions: suggestions.slice(0, 8) });
  } catch (error) {
    console.error('Error building planner suggestions:', error);
    return res.status(500).json({ error: 'Failed to build planner suggestions' });
  }
};
