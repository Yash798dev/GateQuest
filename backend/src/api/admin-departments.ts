import { Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { decideDepartmentRequest } from '../services/departmentRequests';
import { DomainError } from '../services/security/deviceAuth';

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];

export const listDepartmentRequests = async (req: AuthRequest, res: Response) => {
  try {
    const where: Prisma.DepartmentChangeRequestWhereInput = {};
    if (typeof req.query.status === 'string' && STATUSES.includes(req.query.status)) where.status = req.query.status as never;
    const [rows, total] = await Promise.all([
      prisma.departmentChangeRequest.findMany({
        where,
        orderBy: { requestedAt: 'desc' },
        take: 100,
        include: { user: { select: { email: true, fullName: true } } }
      }),
      prisma.departmentChangeRequest.count({ where })
    ]);
    return res.json({
      requests: rows.map(({ user, ...row }) => ({ ...row, accountEmail: user.email, accountName: user.fullName })),
      total
    });
  } catch (error) {
    console.error('Failed to load department requests', (error as Error).message);
    return res.status(500).json({ error: 'Failed to load department requests' });
  }
};

const decide = (approve: boolean) => async (req: AuthRequest, res: Response) => {
  try {
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) || null : null;
    await decideDepartmentRequest(req.userId!, req.params.id, approve, note);
    return res.json({ success: true });
  } catch (error) {
    if (error instanceof DomainError) return res.status(error.status).json({ error: error.message, code: error.code });
    console.error('Failed to decide department request', (error as Error).message);
    return res.status(500).json({ error: 'Failed to save the decision' });
  }
};

export const approveDepartmentRequest = decide(true);
export const rejectDepartmentRequest = decide(false);
