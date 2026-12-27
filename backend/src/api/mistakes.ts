import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { departmentOf, inDepartment } from '../services/department';
import { questionDetailInclude, sanitizeQuestion } from '../services/questionService';

export const getMistakes = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { subject, topic, status = 'all' } = req.query;

    const mistakes = await prisma.userMistake.findMany({
      where: { userId },
      orderBy: [{ revisedAt: 'asc' }, { lastWrongAt: 'desc' }]
    });
    const questionIds = mistakes.map(m => m.questionId);
    const questions = questionIds.length
      ? await prisma.question.findMany({ where: { id: { in: questionIds }, ...inDepartment(departmentOf(req)) }, include: questionDetailInclude })
      : [];
    const map = new Map(questions.map(q => [q.id, sanitizeQuestion(q)]));

    let items = mistakes
      .filter(m => map.has(m.questionId))
      .map(m => {
        const question: any = map.get(m.questionId);
        return {
          questionId: m.questionId,
          wrongCount: m.wrongCount,
          lastWrongAt: m.lastWrongAt,
          revisedAt: m.revisedAt,
          needsRevision: !m.revisedAt,
          question
        };
      });

    if (subject) items = items.filter(i => i.question.subject?.subjectCode === String(subject));
    if (topic) items = items.filter(i => i.question.topic?.topicCode === String(topic));
    if (status === 'needs') items = items.filter(i => i.needsRevision);
    if (status === 'revised') items = items.filter(i => !i.needsRevision);

    return res.json({
      mistakes: items,
      counts: {
        total: mistakes.filter(m => map.has(m.questionId)).length,
        needsRevision: mistakes.filter(m => map.has(m.questionId) && !m.revisedAt).length,
        revised: mistakes.filter(m => map.has(m.questionId) && m.revisedAt).length
      }
    });
  } catch (error) {
    console.error('Error fetching mistake book:', error);
    return res.status(500).json({ error: 'Failed to fetch mistake book' });
  }
};

export const reviseMistake = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { questionId } = req.params;
    const revised = req.body?.revised !== false;

    const existing = await prisma.userMistake.findUnique({
      where: { userId_questionId: { userId, questionId } }
    });
    if (!existing) return res.status(404).json({ error: 'Question is not in your mistake book' });

    const updated = await prisma.userMistake.update({
      where: { id: existing.id },
      data: { revisedAt: revised ? new Date() : null }
    });
    return res.json({ questionId, revisedAt: updated.revisedAt, needsRevision: !updated.revisedAt });
  } catch (error) {
    console.error('Error updating mistake:', error);
    return res.status(500).json({ error: 'Failed to update mistake book' });
  }
};

export const addMistake = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const questionId = String(req.body?.questionId ?? '');
    if (!questionId) return res.status(400).json({ error: 'questionId is required' });
    const question = await prisma.question.findFirst({ where: { id: questionId, ...inDepartment(departmentOf(req)) }, select: { id: true } });
    if (!question) return res.status(404).json({ error: 'Question not found' });

    const mistake = await prisma.userMistake.upsert({
      where: { userId_questionId: { userId, questionId } },
      update: { revisedAt: null },
      create: { userId, questionId }
    });
    return res.status(201).json({ questionId, wrongCount: mistake.wrongCount, needsRevision: true });
  } catch (error) {
    console.error('Error adding mistake:', error);
    return res.status(500).json({ error: 'Failed to add to mistake book' });
  }
};

export const removeMistake = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    await prisma.userMistake.deleteMany({ where: { userId, questionId: req.params.questionId } });
    return res.json({ questionId: req.params.questionId, removed: true });
  } catch (error) {
    console.error('Error removing mistake:', error);
    return res.status(500).json({ error: 'Failed to remove from mistake book' });
  }
};
