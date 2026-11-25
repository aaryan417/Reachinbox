import crypto from 'crypto';
import {
  CampaignStatus,
  EmailLogEvent,
  EmailStatus,
  Prisma,
  type ScheduledEmail,
} from '@prisma/client';
import { config } from '../config/env';
import { prisma } from '../config/database';
import {
  enqueueScheduledEmail,
  markEmailQueued,
  removeScheduledEmailJob,
} from '../queues/emailQueue';
import {
  deleteScheduledEmailFromIndexSafe,
  indexScheduledEmailSafe,
} from './elasticsearchService';
import {
  cleanupCampaignAttachmentsIfDone,
  removeFileSafe,
  type UploadedAttachmentInput,
} from './attachmentService';
import { AppError } from '../utils/AppError';
import type { ScheduleEmailsInput } from '../validators/emailValidators';

export interface PaginatedEmailsResult {
  items: ScheduledEmail[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ListEmailsFilter {
  page: number;
  limit: number;
  search?: string;
  campaignId?: string;
  senderAccountId?: string;
  status?: EmailStatus;
  allowedStatuses: EmailStatus[];
  orderBy: Prisma.ScheduledEmailOrderByWithRelationInput[];
}

export async function scheduleEmails(
  userId: string,
  input: ScheduleEmailsInput,
  attachments: UploadedAttachmentInput[] = [],
) {
  const startTime = new Date(input.scheduledAt);
  const delayMs = input.delayBetweenEmailsMs ?? config.worker.minDelayBetweenEmailsMs;
  const hourlyLimit = input.hourlyLimit ?? config.worker.maxEmailsPerHourPerSender;

  if (input.senderAccountId) {
    const sender = await prisma.senderAccount.findFirst({
      where: { id: input.senderAccountId, userId, isActive: true },
      select: { id: true },
    });
    if (!sender) {
      throw new AppError('Sender account not found or inaccessible', 404);
    }
  }

  const recipientKeys = input.recipients.map((recipient, index) => ({
    email: recipient.email.toLowerCase(),
    name: recipient.name ?? null,
    scheduledAt: new Date(startTime.getTime() + index * delayMs),
    idempotencyKey: input.idempotencyKey
      ? `${userId}:${input.idempotencyKey}:${index}`
      : `${userId}:${crypto.randomUUID()}`,
  }));

  if (input.idempotencyKey) {
    const existing = await prisma.scheduledEmail.findFirst({
      where: {
        userId,
        idempotencyKey: { in: recipientKeys.map((r) => r.idempotencyKey) },
      },
      select: { id: true },
    });

    if (existing) {
      throw new AppError(
        'Duplicate scheduling request: idempotencyKey has already been used',
        409,
      );
    }
  }

  try {
    const persisted = await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          userId,
          senderAccountId: input.senderAccountId ?? null,
          name: input.campaignName ?? input.subject.slice(0, 100),
          subject: input.subject,
          bodyHtml: input.bodyHtml,
          bodyText: input.bodyText ?? null,
          status: CampaignStatus.SCHEDULED,
          scheduledAt: startTime,
          delayBetweenEmailsMs: delayMs,
          hourlyLimit,
          totalRecipients: recipientKeys.length,
        },
      });

      if (attachments.length > 0) {
        await tx.emailAttachment.createMany({
          data: attachments.map((att) => ({
            campaignId: campaign.id,
            originalName: att.originalName,
            mimeType: att.mimeType,
            sizeBytes: att.sizeBytes,
            storageKey: att.storageKey,
            storagePath: att.storagePath,
          })),
        });
      }

      const createdEmails: ScheduledEmail[] = [];

      for (const item of recipientKeys) {
        const scheduledEmail = await tx.scheduledEmail.create({
          data: {
            userId,
            campaignId: campaign.id,
            senderAccountId: input.senderAccountId ?? null,
            recipientEmail: item.email,
            recipientName: item.name,
            subject: input.subject,
            bodyHtml: input.bodyHtml,
            bodyText: input.bodyText ?? null,
            status: EmailStatus.PENDING,
            scheduledAt: item.scheduledAt,
            idempotencyKey: item.idempotencyKey,
          },
        });

        await tx.emailLog.create({
          data: {
            scheduledEmailId: scheduledEmail.id,
            userId,
            event: EmailLogEvent.CREATED,
            details: `Scheduled for ${item.scheduledAt.toISOString()}`,
          },
        });

        createdEmails.push(scheduledEmail);
      }

      return {
        campaign,
        scheduledEmails: createdEmails,
      };
    });

    // Enqueue delayed BullMQ jobs only after successful DB commit
    const queuedEmails: ScheduledEmail[] = [];
    for (const email of persisted.scheduledEmails) {
      const jobId = await enqueueScheduledEmail(email);
      const updated = await markEmailQueued(
        email.id,
        userId,
        jobId,
        `Enqueued in BullMQ (jobId: ${jobId})`,
      );
      void indexScheduledEmailSafe(updated.id);
      queuedEmails.push(updated);
    }

    return {
      campaign: persisted.campaign,
      scheduledEmails: queuedEmails,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(
        'Duplicate scheduling request: idempotencyKey has already been used',
        409,
      );
    }
    throw error;
  }
}

export async function listEmails(
  userId: string,
  filter: ListEmailsFilter,
): Promise<PaginatedEmailsResult> {
  const statusFilter: Prisma.ScheduledEmailWhereInput['status'] = filter.status
    ? filter.status
    : { in: filter.allowedStatuses };

  const where: Prisma.ScheduledEmailWhereInput = {
    userId,
    status: statusFilter,
    ...(filter.campaignId && { campaignId: filter.campaignId }),
    ...(filter.senderAccountId && { senderAccountId: filter.senderAccountId }),
    ...(filter.search && {
      OR: [
        { recipientEmail: { contains: filter.search, mode: 'insensitive' } },
        { subject: { contains: filter.search, mode: 'insensitive' } },
      ],
    }),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [items, total] = await Promise.all([
    prisma.scheduledEmail.findMany({
      where,
      orderBy: filter.orderBy,
      skip,
      take: filter.limit,
    }),
    prisma.scheduledEmail.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page: filter.page,
      limit: filter.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filter.limit)),
    },
  };
}

export async function getScheduledEmailById(userId: string, emailId: string) {
  const email = await prisma.scheduledEmail.findFirst({
    where: { id: emailId, userId },
    include: {
      campaign: {
        select: {
          id: true,
          name: true,
          status: true,
          attachments: {
            select: {
              id: true,
              originalName: true,
              mimeType: true,
              sizeBytes: true,
              createdAt: true,
            },
          },
        },
      },
      senderAccount: {
        select: { id: true, email: true, displayName: true, provider: true },
      },
      logs: {
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!email) {
    throw new AppError('Scheduled email not found', 404);
  }

  return email;
}

const CANCELLABLE_STATUSES = new Set<EmailStatus>([
  EmailStatus.PENDING,
  EmailStatus.QUEUED,
  EmailStatus.RATE_LIMITED,
]);

export async function cancelScheduledEmail(userId: string, emailId: string) {
  const existing = await prisma.scheduledEmail.findFirst({
    where: { id: emailId, userId },
  });

  if (!existing) {
    throw new AppError('Scheduled email not found', 404);
  }

  if (!CANCELLABLE_STATUSES.has(existing.status)) {
    throw new AppError(`Cannot cancel email with status ${existing.status}`, 409);
  }

  const cancelled = await prisma.$transaction(async (tx) => {
    const result = await tx.scheduledEmail.updateMany({
      where: {
        id: existing.id,
        userId,
        status: { in: Array.from(CANCELLABLE_STATUSES) },
      },
      data: { status: EmailStatus.CANCELLED },
    });

    if (result.count === 0) {
      throw new AppError('Email status changed and can no longer be cancelled', 409);
    }

    const updated = await tx.scheduledEmail.findUniqueOrThrow({
      where: { id: existing.id },
    });

    await tx.emailLog.create({
      data: {
        scheduledEmailId: existing.id,
        userId,
        event: EmailLogEvent.CANCELLED,
        details: 'Cancelled by user',
      },
    });

    return updated;
  });

  await removeScheduledEmailJob(cancelled.id);
  await cleanupCampaignAttachmentsIfDone(cancelled.campaignId);
  void indexScheduledEmailSafe(cancelled.id);
  return cancelled;
}

const DELETABLE_SENT_STATUSES = new Set<EmailStatus>([
  EmailStatus.SENT,
  EmailStatus.FAILED,
]);

export async function deleteSentEmail(userId: string, emailId: string) {
  const existing = await prisma.scheduledEmail.findFirst({
    where: { id: emailId, userId },
  });

  if (!existing) {
    throw new AppError('Email not found', 404);
  }

  if (!DELETABLE_SENT_STATUSES.has(existing.status)) {
    throw new AppError(
      `Only completed (SENT or FAILED) emails can be deleted; current status is ${existing.status}`,
      409,
    );
  }

  const filePathsToDelete = await prisma.$transaction(async (tx) => {
    const deleted = await tx.scheduledEmail.deleteMany({
      where: {
        id: existing.id,
        userId,
        status: { in: Array.from(DELETABLE_SENT_STATUSES) },
      },
    });

    if (deleted.count === 0) {
      throw new AppError('Email could not be deleted because its status changed', 409);
    }

    if (!existing.campaignId) {
      return [];
    }

    const remainingInCampaign = await tx.scheduledEmail.count({
      where: { campaignId: existing.campaignId },
    });

    if (remainingInCampaign > 0) {
      return [];
    }

    const attachments = await tx.emailAttachment.findMany({
      where: { campaignId: existing.campaignId },
      select: { storagePath: true },
    });

    if (attachments.length > 0) {
      await tx.emailAttachment.deleteMany({
        where: { campaignId: existing.campaignId },
      });
    }

    return attachments.map((att) => att.storagePath);
  });

  await Promise.all(filePathsToDelete.map((p) => removeFileSafe(p)));
  void deleteScheduledEmailFromIndexSafe(existing.id);

  return { id: existing.id };
}
