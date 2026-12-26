import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import config from '../config/env';
import prisma from '../config/database';

export interface AuthRequest extends Request {
  userId?: string;
  user?: {
    id: string;
    email: string;
    isAdmin: boolean;
  };
}

function extractUserId(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.substring(7);
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as { userId?: string };
    return decoded.userId ?? null;
  } catch {
    return null;
  }
}

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const userId = extractUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, isAdmin: true, isActive: true }
    });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Account is not active' });
    }
    req.userId = user.id;
    req.user = { id: user.id, email: user.email, isAdmin: user.isAdmin };
    return next();
  } catch (error) {
    return next(error);
  }
};

export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const userId = extractUserId(req);
  if (userId) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, isAdmin: true, isActive: true }
      });
      if (user && user.isActive) {
        req.userId = user.id;
        req.user = { id: user.id, email: user.email, isAdmin: user.isAdmin };
      }
    } catch {
      // Ignore invalid tokens for optional authentication.
    }
  }
  return next();
};

export const requireAdmin = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { isAdmin: true, isActive: true }
    });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Account is not active' });
    }
    if (!user.isAdmin) {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};
