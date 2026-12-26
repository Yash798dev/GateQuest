import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { serializeProgress } from '../services/userStats';

export const getProgress = async (req: AuthRequest, res: Response) => {
  try {
    const requested = req.params.userId;
    if (requested === 'me' || requested === req.userId) {
      const [user, progress, bookmarks, notes, mistakes] = await Promise.all([
        prisma.user.findUnique({
          where: { id: req.userId },
          select: {
            id: true,
            email: true,
            fullName: true,
            displayName: true,
            avatarUrl: true,
            targetExamYear: true,
            targetDepartment: true,
            createdAt: true
          }
        }),
        prisma.userProgress.findUnique({ where: { userId: req.userId } }),
        prisma.userBookmark.count({ where: { userId: req.userId } }),
        prisma.userNote.count({ where: { userId: req.userId } }),
        prisma.userMistake.count({ where: { userId: req.userId, revisedAt: null } })
      ]);

      if (!user) return res.status(404).json({ error: 'User not found' });
      return res.json({
        user,
        progress: serializeProgress(progress),
        counts: { bookmarks, notes, mistakesToRevise: mistakes }
      });
    }
    return res.status(403).json({ error: 'Can only view your own progress' });
  } catch (error) {
    console.error('Error fetching progress:', error);
    return res.status(500).json({ error: 'Failed to fetch progress' });
  }
};
