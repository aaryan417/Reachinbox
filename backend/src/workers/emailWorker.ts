import {
  DelayedError,
  UnrecoverableError,
  Worker,
  type ConnectionOptions,
  type Job,
} from 'bullmq';
import { EmailLogEvent, EmailStatus } from '@prisma/client';
import { config } from '../config/env';
import { prisma } from '../config/database';
import {
  EMAIL_QUEUE_NAME,
  getBullmqConnectionOptions,
  type EmailJobData,
} from '../queues/emailQueue';
import {
  getEmailDeliveryProvider,
  type EmailDeliveryProvider,
} from '../services/emailDeliveryService';
import { getRateLimiter, type RedisRateLimiter } from '../services/rateLimiterService';
import { indexScheduledEmailSafe } from '../services/elasticsearchService';
import { cleanupCampaignAttachmentsIfDone } from '../services/attachmentService';
import { notifyRateLimitReached } from '../services/slackService';

export interface EmailWorkerOptions {
  queueName?: string;
  connection?: ConnectionOptions;
  concurrency?: number;
  deliveryProvider?: EmailDeliveryProvider;
  rateLimiter?: RedisRateLimiter | null;
}

export interface ProcessEmailJobContext {
  token?: string;
  rateLimiter?: RedisRateLimiter | null;
}

export async function processEmailJob(
  job: Pick<Job<EmailJobData>, 'data' | 'attemptsMade' | 'opts' | 'moveToDelayed'>,
  deliveryProvider: EmailDeliveryProvider = getEmailDeliveryProvider(),
  context: ProcessEmailJobContext = {},
): Promise<void> {
  const { scheduledEmailId } = job.data;

  const email = await prisma.scheduledEmail.findUnique({
    where: { id: scheduledEmailId },
    include: {
      senderAccount: {
        select: { email: true, displayName: true, maxEmailsPerHour: true },
      },
      campaign: {
        select: {
          hourlyLimit: true,
          delayBetweenEmailsMs: true,
          attachments: {
            select: {
              originalName: true,
              storageKey: true,
              mimeType: true,
            },
          },
        },
      },
    },
  });

  if (!email) {
    return;
  }

  if (email.status === EmailStatus.CANCELLED || email.status === EmailStatus.SENT) {
    return;
  }

  // Atomically claim the email so duplicate workers never send twice.
  // If attemptsMade > 0 (stalled/retry recovery), allow re-claiming an interrupted SENDING row.
  const claimableStatuses: EmailStatus[] = [
    EmailStatus.PENDING,
    EmailStatus.QUEUED,
    EmailStatus.RATE_LIMITED,
    ...(job.attemptsMade > 0 ? [EmailStatus.SENDING] : []),
  ];

  const claimed = await prisma.scheduledEmail.updateMany({
    where: {
      id: scheduledEmailId,
      status: { in: claimableStatuses },
    },
    data: { status: EmailStatus.SENDING },
  });

  if (claimed.count === 0) {
    return;
  }

  // Enforce distributed rate limit & minimum delay before sending
  const limiter =
    context.rateLimiter === null ? null : (context.rateLimiter ?? getRateLimiter());

  if (limiter) {
    const senderHourlyLimit =
      email.senderAccount?.maxEmailsPerHour ?? config.worker.maxEmailsPerHourPerSender;
    const campaignHourlyLimit = email.campaign?.hourlyLimit ?? 0;
    const minDelayMs =
      email.campaign?.delayBetweenEmailsMs ?? config.worker.minDelayBetweenEmailsMs;
    const senderKey = email.senderAccountId ?? email.userId;

    const decision = await limiter.acquireSendSlot({
      senderKey,
      campaignKey: email.campaignId,
      senderHourlyLimit,
      campaignHourlyLimit,
      globalHourlyLimit: config.worker.maxEmailsPerHourGlobal,
      minDelayMs,
    });

    if (!decision.allowed) {
      const deferUntil = Date.now() + decision.retryAfterMs;
      if (typeof job.moveToDelayed === 'function') {
        await job.moveToDelayed(deferUntil, context.token);
      }

      await prisma.$transaction(async (tx) => {
        await tx.scheduledEmail.update({
          where: { id: email.id },
          data: {
            status: EmailStatus.RATE_LIMITED,
            scheduledAt: new Date(deferUntil),
            lastError: null,
          },
        });
        await tx.emailLog.create({
          data: {
            scheduledEmailId: email.id,
            userId: email.userId,
            event: EmailLogEvent.RATE_LIMITED,
            details: `Deferred (${decision.reason}) until ${new Date(deferUntil).toISOString()}`,
            metadata: {
              reason: decision.reason,
              retryAfterMs: decision.retryAfterMs,
              deferUntil: new Date(deferUntil).toISOString(),
            },
          },
        });
      });

      void indexScheduledEmailSafe(email.id);
      void notifyRateLimitReached({
        userId: email.userId,
        reason: decision.reason,
        senderKey,
        campaignId: email.campaignId,
        deferUntil: new Date(deferUntil),
      }).catch((err: unknown) => {
        console.error('[Slack] Rate-limit notification error:', err);
      });

      throw new DelayedError();
    }
  }

  await prisma.emailLog.create({
    data: {
      scheduledEmailId,
      userId: email.userId,
      event: EmailLogEvent.ATTEMPTING,
      details: `Attempt ${job.attemptsMade + 1}`,
    },
  });

  let acceptedMessageId: string | null = null;

  try {
    const result = await deliveryProvider.sendEmail({
      scheduledEmailId: email.id,
      recipientEmail: email.recipientEmail,
      recipientName: email.recipientName,
      subject: email.subject,
      bodyHtml: email.bodyHtml,
      bodyText: email.bodyText,
      senderAccountId: email.senderAccountId,
      senderEmail: email.senderAccount?.email ?? null,
      senderName: email.senderAccount?.displayName ?? null,
      attachments: (email.campaign?.attachments ?? []).map((att) => ({
        filename: att.originalName,
        storageKey: att.storageKey,
        contentType: att.mimeType,
      })),
    });

    acceptedMessageId = result.messageId;

    await prisma.$transaction(async (tx) => {
      await tx.scheduledEmail.update({
        where: { id: email.id },
        data: {
          status: EmailStatus.SENT,
          sentAt: result.acceptedAt,
          messageId: result.messageId,
          lastError: null,
        },
      });

      if (email.campaignId) {
        await tx.campaign.update({
          where: { id: email.campaignId },
          data: { sentCount: { increment: 1 } },
        });
      }

      await tx.emailLog.create({
        data: {
          scheduledEmailId: email.id,
          userId: email.userId,
          event: EmailLogEvent.SENT,
          details: result.previewUrl
            ? `Delivered (${result.messageId}) | Preview: ${result.previewUrl}`
            : `Delivered (${result.messageId})`,
          metadata: {
            messageId: result.messageId,
            previewUrl: result.previewUrl ?? null,
          },
        },
      });
    });

    void indexScheduledEmailSafe(email.id);
    await cleanupCampaignAttachmentsIfDone(email.campaignId);
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'Unknown delivery error';
    const errorMessage = acceptedMessageId
      ? `SMTP accepted (${acceptedMessageId}) but DB persistence failed: ${rawMessage}`
      : rawMessage;
    const maxAttempts = job.opts.attempts ?? config.worker.maxAttempts;
    const isUnrecoverable = error instanceof UnrecoverableError;
    const isFinalAttempt = isUnrecoverable || job.attemptsMade + 1 >= maxAttempts;

    await prisma.$transaction(async (tx) => {
      await tx.scheduledEmail.update({
        where: { id: email.id },
        data: {
          status: isFinalAttempt ? EmailStatus.FAILED : EmailStatus.QUEUED,
          failedAt: isFinalAttempt ? new Date() : null,
          retryCount: { increment: 1 },
          lastError: errorMessage,
        },
      });

      if (isFinalAttempt && email.campaignId) {
        await tx.campaign.update({
          where: { id: email.campaignId },
          data: { failedCount: { increment: 1 } },
        });
      }

      await tx.emailLog.create({
        data: {
          scheduledEmailId: email.id,
          userId: email.userId,
          event: isFinalAttempt ? EmailLogEvent.FAILED : EmailLogEvent.RETRIED,
          details: errorMessage,
        },
      });
    });

    void indexScheduledEmailSafe(email.id);
    if (isFinalAttempt) {
      await cleanupCampaignAttachmentsIfDone(email.campaignId);
    }
    throw error;
  }
}

export function createEmailWorker(
  options: EmailWorkerOptions = {},
): Worker<EmailJobData> {
  const queueName = options.queueName ?? EMAIL_QUEUE_NAME;
  const connection = options.connection ?? getBullmqConnectionOptions();
  const concurrency = options.concurrency ?? config.worker.concurrency;
  const provider = options.deliveryProvider ?? getEmailDeliveryProvider();
  const rateLimiter = options.rateLimiter;

  const worker = new Worker<EmailJobData>(
    queueName,
    async (job, token) => processEmailJob(job, provider, { token, rateLimiter }),
    {
      connection,
      concurrency,
    },
  );

  worker.on('failed', (job, err) => {
    console.error(
      `[Worker] Job ${job?.id ?? 'unknown'} failed (attempt ${job?.attemptsMade ?? 0}): ${err.message}`,
    );
  });

  worker.on('error', (err) => {
    console.error('[Worker] Redis/Worker error:', err.message);
  });

  return worker;
}

let workerInstance: Worker<EmailJobData> | null = null;

export function startEmailWorker(): Worker<EmailJobData> {
  if (!workerInstance) {
    workerInstance = createEmailWorker();
  }
  return workerInstance;
}

export async function stopEmailWorker(): Promise<void> {
  if (workerInstance) {
    await workerInstance.close();
    workerInstance = null;
  }
}
