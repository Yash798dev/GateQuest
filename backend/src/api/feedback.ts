import { Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { now } from '../services/clock';

const KINDS = ['Idea', 'Problem', 'Question', 'Praise'];
const MESSAGE_LIMIT = 1500;
const PAGE_SIZE = 20;

export const submitFeedback = async (req: AuthRequest, res: Response) => {
  try {
    const { kind, rating, message } = req.body ?? {};
    const text = typeof message === 'string' ? message.replace(/\u0000/g, '').trim() : '';
    if (!KINDS.includes(kind)) return res.status(400).json({ error: 'Choose what kind of feedback this is' });
    if (!text) return res.status(400).json({ error: 'Write your feedback first' });
    if (text.length > MESSAGE_LIMIT) return res.status(400).json({ error: `Keep your message under ${MESSAGE_LIMIT} characters` });
    if (rating != null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
      return res.status(400).json({ error: 'A rating is from 1 to 5' });
    }

    const saved = await prisma.feedback.create({
      data: { userId: req.userId!, kind, rating: rating ?? null, message: text },
      select: { id: true }
    });
    return res.status(201).json(saved);
  } catch (error) {
    console.error('Failed to save feedback', (error as Error).message);
    return res.status(500).json({ error: 'Your feedback could not be saved. Please try again.' });
  }
};

/** Administrators only. `status` is new, resolved or all. */
export const listFeedback = async (req: AuthRequest, res: Response) => {
  try {
    const status = req.query.status;
    const where: Prisma.FeedbackWhereInput =
      status === 'new' ? { resolvedAt: null } : status === 'resolved' ? { resolvedAt: { not: null } } : {};
    const page = Math.max(0, Math.trunc(Number(req.query.page)) || 0);
    const [rows, total, unresolved] = await Promise.all([
      prisma.feedback.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: page * PAGE_SIZE,
        take: PAGE_SIZE,
        include: { user: { select: { email: true, fullName: true, targetDepartment: true } } }
      }),
      prisma.feedback.count({ where }),
      prisma.feedback.count({ where: { resolvedAt: null } })
    ]);
    return res.json({
      feedback: rows.map(({ user, userId: _userId, ...row }) => ({
        ...row,
        accountEmail: user.email,
        accountName: user.fullName,
        department: user.targetDepartment
      })),
      total,
      unresolved,
      pageSize: PAGE_SIZE
    });
  } catch (error) {
    console.error('Failed to load feedback', (error as Error).message);
    return res.status(500).json({ error: 'Failed to load feedback' });
  }
};

export const updateFeedback = async (req: AuthRequest, res: Response) => {
  try {
    if (typeof req.body?.resolved !== 'boolean') return res.status(400).json({ error: '`resolved` must be true or false' });
    const { count } = await prisma.feedback.updateMany({
      where: { id: req.params.id },
      data: { resolvedAt: req.body.resolved ? now() : null }
    });
    if (!count) return res.status(404).json({ error: 'Feedback not found' });
    return res.json({ success: true });
  } catch (error) {
    console.error('Failed to update feedback', (error as Error).message);
    return res.status(500).json({ error: 'Failed to update feedback' });
  }
};
