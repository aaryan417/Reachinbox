import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { EmailStatus, type Prisma } from '@prisma/client';
import type { ZodType } from 'zod';
import {
  emailIdParamSchema,
  listScheduledQuerySchema,
  listSentQuerySchema,
  scheduleEmailsSchema,
  type ListScheduledQuery,
  type ListSentQuery,
} from '../validators/emailValidators';
import * as emailService from '../services/emailService';
import {
  cleanupUploadedFiles,
  sanitizeAttachmentFilename,
  type UploadedAttachmentInput,
} from '../services/attachmentService';
import { AppError } from '../utils/AppError';

function getAuthenticatedUserId(req: Request): string {
  if (!req.user?.id) {
    throw new Error('Authenticated user missing on request');
  }
  return req.user.id;
}

function createEmailListHandler<T extends ListScheduledQuery | ListSentQuery>(
  schema: ZodType<T>,
  allowedStatuses: EmailStatus[],
  orderBy: Prisma.ScheduledEmailOrderByWithRelationInput[],
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const query = schema.parse(req.query);
      const result = await emailService.listEmails(userId, {
        ...query,
        allowedStatuses,
        orderBy,
      });

      res.status(200).json({
        success: true,
        data: result.items,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  };
}

function parseScheduleBody(req: Request): unknown {
  if (!req.is('multipart/form-data')) {
    return req.body;
  }

  const raw = (req.body ?? {}) as Record<string, unknown>;
  let recipients: unknown = raw.recipients;
  if (typeof raw.recipients === 'string') {
    try {
      recipients = JSON.parse(raw.recipients);
    } catch {
      throw new AppError('Invalid recipients JSON in multipart form data', 400);
    }
  }

  return {
    ...raw,
    recipients,
    ...(typeof raw.delayBetweenEmailsMs === 'string' && raw.delayBetweenEmailsMs.trim()
      ? { delayBetweenEmailsMs: Number(raw.delayBetweenEmailsMs) }
      : {}),
    ...(typeof raw.hourlyLimit === 'string' && raw.hourlyLimit.trim()
      ? { hourlyLimit: Number(raw.hourlyLimit) }
      : {}),
  };
}

interface UploadedFileShape {
  originalname: string;
  mimetype: string;
  size: number;
  filename: string;
  path: string;
}

export async function scheduleEmails(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const files = Array.isArray(req.files) ? (req.files as UploadedFileShape[]) : [];
  try {
    const userId = getAuthenticatedUserId(req);
    const input = scheduleEmailsSchema.parse(parseScheduleBody(req));
    const attachments: UploadedAttachmentInput[] = files.map((file) => ({
      originalName: sanitizeAttachmentFilename(file.originalname),
      mimeType: file.mimetype,
      sizeBytes: file.size,
      storageKey: file.filename,
      storagePath: file.path,
    }));

    const result = await emailService.scheduleEmails(userId, input, attachments);

    res.status(201).json({
      success: true,
      message: `Scheduled ${result.scheduledEmails.length} email(s)`,
      data: result,
    });
  } catch (error) {
    await cleanupUploadedFiles(files);
    next(error);
  }
}

export const getScheduledEmails = createEmailListHandler(
  listScheduledQuerySchema,
  [
    EmailStatus.PENDING,
    EmailStatus.QUEUED,
    EmailStatus.SENDING,
    EmailStatus.RATE_LIMITED,
  ],
  [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
);

export const getSentEmails = createEmailListHandler(
  listSentQuerySchema,
  [EmailStatus.SENT, EmailStatus.FAILED],
  [{ sentAt: 'desc' }, { updatedAt: 'desc' }],
);

export async function getEmailById(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = getAuthenticatedUserId(req);
    const { id } = emailIdParamSchema.parse(req.params);
    const email = await emailService.getScheduledEmailById(userId, id);

    res.status(200).json({
      success: true,
      data: { email },
    });
  } catch (error) {
    next(error);
  }
}

export async function cancelEmail(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = getAuthenticatedUserId(req);
    const { id } = emailIdParamSchema.parse(req.params);
    const email = await emailService.cancelScheduledEmail(userId, id);

    res.status(200).json({
      success: true,
      message: 'Scheduled email cancelled',
      data: { email },
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteSentEmailHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = getAuthenticatedUserId(req);
    const { id } = emailIdParamSchema.parse(req.params);
    const deleted = await emailService.deleteSentEmail(userId, id);

    res.status(200).json({
      success: true,
      message: 'Email deleted from Sent history',
      data: deleted,
    });
  } catch (error) {
    next(error);
  }
}
