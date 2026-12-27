import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { departmentOf, inDepartment } from '../services/department';
import { questionListInclude, sanitizeQuestion } from '../services/questionService';

function cleanCollection(value: any): string {
  const text = typeof value === 'string' ? value.trim().slice(0, 40) : '';
  return text || 'Saved';
}

export const getBookmarks = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const bookmarks = await prisma.userBookmark.findMany({
      where: { userId },
      orderBy: { bookmarkedAt: 'desc' }
    });
    const questionIds = bookmarks.map(b => b.questionId);
    const questions = questionIds.length
      ? await prisma.question.findMany({ where: { id: { in: questionIds }, ...inDepartment(departmentOf(req)) }, include: questionListInclude })
      : [];
    const map = new Map(questions.map(q => [q.id, sanitizeQuestion(q)]));

    const shaped = bookmarks
      .filter(b => map.has(b.questionId))
      .map(b => ({
        id: b.id,
        questionId: b.questionId,
        notes: b.notes,
        collection: b.collection ?? 'Saved',
        bookmarkedAt: b.bookmarkedAt,
        question: map.get(b.questionId)
      }));

    const collections = Array.from(new Set(shaped.map(b => b.collection))).sort((a, b) => a.localeCompare(b));
    if (!collections.includes('Saved')) collections.unshift('Saved');

    return res.json({ bookmarks: shaped, collections, total: shaped.length });
  } catch (error) {
    console.error('Error fetching bookmarks:', error);
    return res.status(500).json({ error: 'Failed to fetch bookmarks' });
  }
};

export const addBookmark = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { questionId, notes, collection } = req.body || {};
    if (!questionId) return res.status(400).json({ error: 'questionId is required' });

    const question = await prisma.question.findFirst({ where: { id: String(questionId), ...inDepartment(departmentOf(req)) }, select: { id: true } });
    if (!question) return res.status(404).json({ error: 'Question not found' });

    const noteValue = notes === undefined || notes === null ? undefined : String(notes).slice(0, 5000);
    const bookmark = await prisma.userBookmark.upsert({
      where: { userId_questionId: { userId, questionId: question.id } },
      update: {
        ...(noteValue !== undefined ? { notes: noteValue || null } : {}),
        ...(collection !== undefined ? { collection: cleanCollection(collection) } : {})
      },
      create: {
        userId,
        questionId: question.id,
        notes: noteValue || null,
        collection: cleanCollection(collection)
      }
    });
    return res.status(201).json(bookmark);
  } catch (error) {
    console.error('Error adding bookmark:', error);
    return res.status(500).json({ error: 'Failed to add bookmark' });
  }
};

export const updateBookmark = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { questionId } = req.params;
    const { notes, collection } = req.body || {};
    const existing = await prisma.userBookmark.findUnique({
      where: { userId_questionId: { userId, questionId } }
    });
    if (!existing) return res.status(404).json({ error: 'Bookmark not found' });

    const bookmark = await prisma.userBookmark.update({
      where: { id: existing.id },
      data: {
        ...(notes !== undefined ? { notes: notes ? String(notes).slice(0, 5000) : null } : {}),
        ...(collection !== undefined ? { collection: cleanCollection(collection) } : {})
      }
    });
    return res.json(bookmark);
  } catch (error) {
    console.error('Error updating bookmark:', error);
    return res.status(500).json({ error: 'Failed to update bookmark' });
  }
};

export const removeBookmark = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { questionId } = req.params;
    await prisma.userBookmark.deleteMany({ where: { userId, questionId } });
    return res.json({ success: true });
  } catch (error) {
    console.error('Error removing bookmark:', error);
    return res.status(500).json({ error: 'Failed to remove bookmark' });
  }
};
