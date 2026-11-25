import type { Request, Response, NextFunction } from 'express';
import { getUserById } from '../services/authService';
import { config } from '../config/env';

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = req.session?.userId;

  if (!userId) {
    res.status(401).json({
      success: false,
      message: 'Authentication required. Please sign in.',
    });
    return;
  }

  try {
    const user = await getUserById(userId);
    if (!user) {
      req.session.destroy(() => {
        res.clearCookie(config.session.cookieName);
        res.status(401).json({
          success: false,
          message: 'Session is no longer valid. Please sign in again.',
        });
      });
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      success: false,
      message: 'Authentication required.',
    });
    return;
  }

  if (!config.admin.emails.includes(req.user.email.toLowerCase())) {
    res.status(403).json({
      success: false,
      message: 'Admin privileges required to access this resource.',
    });
    return;
  }

  next();
}
