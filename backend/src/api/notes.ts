import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { DepartmentCode, departmentOf, inDepartment } from '../services/department';
import { questionListInclude, sanitizeQuestion } from '../services/questionService';

const TITLE_LIMIT = 200;
const CONTENT_LIMIT = 20000;

function cleanString(value: any, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Attaches linked questions; notes linked to the other department's questions are left out. */
async function attachQuestions(notes: any[], department: DepartmentCode) {
  const questionIds = Array.from(new Set(notes.map(n => n.questionId).filter(Boolean))) as string[];
  if (questionIds.length === 0) return notes;
  const questions = await prisma.question.findMany({ where: { id: { in: questionIds }, ...inDepartment(department) }, include: questionListInclude });
  const map = new Map(questions.map(q => [q.id, sanitizeQuestion(q)]));
  return notes
    .filter(n => !n.questionId || map.has(n.questionId))
    .map(n => ({ ...n, question: n.questionId ? map.get(n.questionId)! : null }));
}

export const getNotes = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { subject, query, questionId } = req.query;
    const where: any = { userId };
    if (subject) where.subjectCode = String(subject);
    if (questionId) where.questionId = String(questionId);
    if (query && String(query).trim()) {
      const q = String(query).trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { content: { contains: q, mode: 'insensitive' } }
      ];
    }
    const notes = await prisma.userNote.findMany({ where, orderBy: { updatedAt: 'desc' } });
    const visible = await attachQuestions(notes, departmentOf(req));
    return res.json({ notes: visible, total: visible.length });
  } catch (error) {
    console.error('Error fetching notes:', error);
    return res.status(500).json({ error: 'Failed to fetch notes' });
  }
};

export const createNote = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const title = cleanString(req.body?.title, TITLE_LIMIT);
    const content = cleanString(req.body?.content, CONTENT_LIMIT);
    const subjectCode = cleanString(req.body?.subjectCode, 120) || null;
    const questionId = cleanString(req.body?.questionId, 80) || null;

    if (!title) return res.status(400).json({ error: 'Note title is required' });
    if (!content) return res.status(400).json({ error: 'Note content is required' });
    if (questionId) {
      const exists = await prisma.question.findFirst({ where: { id: questionId, ...inDepartment(departmentOf(req)) }, select: { id: true } });
      if (!exists) return res.status(404).json({ error: 'Linked question not found' });
    }

    const note = await prisma.userNote.create({
      data: { userId, title, content, subjectCode, questionId }
    });
    const [shaped] = await attachQuestions([note], departmentOf(req));
    return res.status(201).json(shaped);
  } catch (error) {
    console.error('Error creating note:', error);
    return res.status(500).json({ error: 'Failed to create note' });
  }
};

export const updateNote = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const existing = await prisma.userNote.findFirst({ where: { id, userId } });
    if (!existing) return res.status(404).json({ error: 'Note not found' });

    const data: any = {};
    if (req.body?.title !== undefined) {
      const title = cleanString(req.body.title, TITLE_LIMIT);
      if (!title) return res.status(400).json({ error: 'Note title cannot be empty' });
      data.title = title;
    }
    if (req.body?.content !== undefined) {
      const content = cleanString(req.body.content, CONTENT_LIMIT);
      if (!content) return res.status(400).json({ error: 'Note content cannot be empty' });
      data.content = content;
    }
    if (req.body?.subjectCode !== undefined) data.subjectCode = cleanString(req.body.subjectCode, 120) || null;
    if (req.body?.questionId !== undefined) {
      const questionId = cleanString(req.body.questionId, 80) || null;
      if (questionId) {
        const exists = await prisma.question.findFirst({ where: { id: questionId, ...inDepartment(departmentOf(req)) }, select: { id: true } });
        if (!exists) return res.status(404).json({ error: 'Linked question not found' });
      }
      data.questionId = questionId;
    }

    const note = await prisma.userNote.update({ where: { id: existing.id }, data });
    const [shaped] = await attachQuestions([note], departmentOf(req));
    return res.json(shaped);
  } catch (error) {
    console.error('Error updating note:', error);
    return res.status(500).json({ error: 'Failed to update note' });
  }
};

export const deleteNote = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const result = await prisma.userNote.deleteMany({ where: { id, userId } });
    if (result.count === 0) return res.status(404).json({ error: 'Note not found' });
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting note:', error);
    return res.status(500).json({ error: 'Failed to delete note' });
  }
};
