import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { EmailStatus } from '@prisma/client';
import { reindexEmails, searchUserEmails } from '../services/elasticsearchService';

const searchQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.nativeEnum(EmailStatus).optional(),
  campaignId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function searchEmails(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = searchQuerySchema.parse(req.query);
    const result = await searchUserEmails(req.user!.id, parsed);

    res.status(200).json({
      success: true,
      data: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

export async function reindexUserEmails(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await reindexEmails({ userId: req.user!.id });
    res.status(200).json({
      success: true,
      message: `Reindexed ${result.indexed} email(s)`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
