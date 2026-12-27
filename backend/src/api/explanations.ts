import { Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { canUse } from '../middleware/access';
import { FEATURE_KEYS } from '../services/access/featureRegistry';
import { departmentOf, inDepartment } from '../services/department';
import type { ExplanationContent } from '../services/explanations/format';

/**
 * Returns the hand-written solution for one question, straight from the database (no AI at runtime).
 * The route is guarded by `explanation.view`; the option-by-option reasoning additionally needs
 * `incorrect_options.view`, so it is removed server-side when that feature is locked.
 */
export const getQuestionExplanation = async (req: AuthRequest, res: Response) => {
  try {
    const row = await prisma.questionExplanation.findFirst({
      where: { questionId: req.params.id, question: inDepartment(departmentOf(req)) },
      select: { questionId: true, status: true, content: true, updatedAt: true }
    });
    if (!row || row.status === 'PENDING' || row.status === 'IN_PROGRESS' || row.status === 'FAILED') {
      return res.status(404).json({ error: 'No detailed solution has been published for this question yet.', code: 'EXPLANATION_NOT_FOUND' });
    }
    const optionsAllowed = await canUse(req, FEATURE_KEYS.INCORRECT_OPTIONS_VIEW);
    const content = row.content as unknown as ExplanationContent;
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.json({
      questionId: row.questionId,
      status: row.status,
      verified: row.status === 'VERIFIED',
      underReview: row.status === 'NEEDS_REVIEW',
      optionsLocked: !optionsAllowed && Object.keys(content.options ?? {}).length > 0,
      content: optionsAllowed ? content : { ...content, options: {} },
      updatedAt: row.updatedAt
    });
  } catch (error) {
    console.error('Error fetching explanation:', error);
    return res.status(500).json({ error: 'Failed to load the explanation' });
  }
};
