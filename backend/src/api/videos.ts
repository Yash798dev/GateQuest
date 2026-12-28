import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { departmentOf } from '../services/department';
import { invalidateRecommendations, recommendationsFor } from '../services/videos/recommend';

const KINDS = ['HELPFUL', 'NOT_RELEVANT', 'INCORRECT', 'UNAVAILABLE'] as const;
const NOTE_LIMIT = 500;
/** This many students reporting a video that no person checked takes it down. */
const AI_REPORT_LIMIT = 2;

/** Scores, priorities and concept ids are internal: students get only what a card shows. */
const card = (v: { videoId: string; youtubeVideoId: string; title: string; channelName: string; thumbnailUrl: string; durationSeconds: number; category: string; checkedBy: 'AI' | 'TEAM' }) => ({
  id: v.videoId,
  youtubeVideoId: v.youtubeVideoId,
  title: v.title,
  channelName: v.channelName,
  thumbnailUrl: v.thumbnailUrl,
  durationSeconds: v.durationSeconds,
  category: v.category,
  checkedBy: v.checkedBy
});

export const getQuestionVideos = async (req: AuthRequest, res: Response) => {
  try {
    const result = await recommendationsFor(req.params.id, departmentOf(req));
    if (!result) return res.status(404).json({ error: 'Question not found' });
    res.setHeader('Cache-Control', 'private, max-age=60');
    return res.json({ videos: result.top.map(card), more: result.more.map(card) });
  } catch (error) {
    console.error('Failed to load video lessons', (error as Error).message);
    return res.status(500).json({ error: 'Failed to load video lessons' });
  }
};

async function withdrawIfReported(videoId: string) {
  const reports = await prisma.videoFeedback.findMany({
    where: { videoId, resolvedAt: null, kind: { not: 'HELPFUL' } },
    select: { userId: true },
    distinct: ['userId']
  });
  if (reports.length < AI_REPORT_LIMIT) return;
  const { count } = await prisma.videoMapping.updateMany({
    where: { videoId, status: 'VERIFIED', reviewedById: null },
    data: { status: 'REJECTED', reviewNote: 'Taken down after student reports' }
  });
  if (!count) return;
  await prisma.videoReviewLog.create({ data: { videoId, action: 'WITHDRAWN_ON_REPORTS', status: 'REJECTED' } });
  invalidateRecommendations();
}

/** One opinion per student per video per question; a later one replaces it. A video a person approved is never removed automatically. */
export const submitVideoFeedback = async (req: AuthRequest, res: Response) => {
  try {
    const { questionId, kind } = req.body ?? {};
    const note = typeof req.body?.note === 'string' ? req.body.note.replace(/\u0000/g, '').trim().slice(0, NOTE_LIMIT) : '';
    if (typeof questionId !== 'string' || !KINDS.includes(kind)) return res.status(400).json({ error: 'Choose what was wrong or helpful' });

    const result = await recommendationsFor(questionId, departmentOf(req));
    if (!result || ![...result.top, ...result.more].some(v => v.videoId === req.params.id)) {
      return res.status(404).json({ error: 'That video is not recommended for this question' });
    }
    const where = { videoId_questionId_userId: { videoId: req.params.id, questionId, userId: req.userId! } };
    await prisma.videoFeedback.upsert({
      where,
      create: { videoId: req.params.id, questionId, userId: req.userId!, kind, note: note || null },
      update: { kind, note: note || null, resolvedAt: null }
    });
    if (kind !== 'HELPFUL') await withdrawIfReported(req.params.id);
    return res.status(201).json({ success: true });
  } catch (error) {
    console.error('Failed to save video feedback', (error as Error).message);
    return res.status(500).json({ error: 'Your feedback could not be saved. Please try again.' });
  }
};
