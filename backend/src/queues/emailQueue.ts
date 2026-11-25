import { Queue, type ConnectionOptions, type JobsOptions } from 'bullmq';
import { EmailLogEvent, EmailStatus, type ScheduledEmail } from '@prisma/client';
import { config } from '../config/env';
import { prisma } from '../config/database';

export const EMAIL_QUEUE_NAME = 'reachinbox-email-delivery';

export interface EmailJobData {
  scheduledEmailId: string;
}

export function getBullmqConnectionOptions(): ConnectionOptions {
  return {
    host: config.redis.host,
    port: config.redis.port,
    password: config.redis.password || undefined,
    maxRetriesPerRequest: null,
  };
}

export function getDefaultJobOptions(): JobsOptions {
  return {
    attempts: config.worker.maxAttempts,
    backoff: {
      type: 'exponential',
      delay: config.worker.backoffDelayMs,
    },
    removeOnComplete: 1000,
    removeOnFail: 1000,
  };
}

let emailQueueInstance: Queue<EmailJobData> | null = null;

export function createEmailQueue(
  queueName = EMAIL_QUEUE_NAME,
  connection: ConnectionOptions = getBullmqConnectionOptions(),
): Queue<EmailJobData> {
  return new Queue<EmailJobData>(queueName, {
    connection,
    defaultJobOptions: getDefaultJobOptions(),
  });
}

export function getEmailQueue(): Queue<EmailJobData> {
  if (!emailQueueInstance) {
    emailQueueInstance = createEmailQueue();
  }
  return emailQueueInstance;
}

export async function closeEmailQueue(): Promise<void> {
  if (emailQueueInstance) {
    await emailQueueInstance.close();
    emailQueueInstance = null;
  }
}

export async function enqueueScheduledEmail(
  scheduledEmail: { id: string; scheduledAt: Date },
  queue: Queue<EmailJobData> = getEmailQueue(),
): Promise<string> {
  const delay = Math.max(0, scheduledEmail.scheduledAt.getTime() - Date.now());
  const jobId = scheduledEmail.id;

  const existing = await queue.getJob(jobId);
  if (existing) {
    return existing.id ?? jobId;
  }

  const job = await queue.add(
    'send-email',
    { scheduledEmailId: scheduledEmail.id },
    {
      jobId,
      delay,
    },
  );

  return job.id ?? jobId;
}

export async function removeScheduledEmailJob(
  scheduledEmailId: string,
  queue: Queue<EmailJobData> = getEmailQueue(),
): Promise<boolean> {
  const job = await queue.getJob(scheduledEmailId);
  if (!job) {
    return false;
  }

  try {
    await job.remove();
    return true;
  } catch {
    // Job may already be active/locked; worker status guard will abort execution
    return false;
  }
}

export async function markEmailQueued(
  emailId: string,
  userId: string,
  jobId: string,
  details: string,
): Promise<ScheduledEmail> {
  const updated = await prisma.scheduledEmail.update({
    where: { id: emailId },
    data: {
      status: EmailStatus.QUEUED,
      bullmqJobId: jobId,
    },
  });
  await prisma.emailLog.create({
    data: {
      scheduledEmailId: emailId,
      userId,
      event: EmailLogEvent.QUEUED,
      details,
    },
  });
  return updated;
}

export async function reconcilePendingEmails(
  queue: Queue<EmailJobData> = getEmailQueue(),
): Promise<number> {
  const pendingEmails = await prisma.scheduledEmail.findMany({
    where: {
      status: {
        in: [
          EmailStatus.PENDING,
          EmailStatus.QUEUED,
          EmailStatus.SENDING,
          EmailStatus.RATE_LIMITED,
        ],
      },
    },
    select: {
      id: true,
      userId: true,
      scheduledAt: true,
      status: true,
      bullmqJobId: true,
    },
  });

  let reconciledCount = 0;

  for (const email of pendingEmails) {
    const existingJob = await queue.getJob(email.id);
    if (!existingJob) {
      const jobId = await enqueueScheduledEmail(email, queue);
      await markEmailQueued(
        email.id,
        email.userId,
        jobId,
        'Reconciled and re-queued on startup',
      );
      reconciledCount += 1;
    } else if (
      email.status === EmailStatus.SENDING ||
      email.status === EmailStatus.RATE_LIMITED
    ) {
      // Reset interrupted SENDING/failed-deferral status back to QUEUED if job is waiting/delayed/failed
      const state = await existingJob.getState();
      if (state === 'waiting' || state === 'delayed' || state === 'failed') {
        await prisma.scheduledEmail.update({
          where: { id: email.id },
          data: { status: EmailStatus.QUEUED },
        });
        if (state === 'failed') {
          await existingJob.retry();
        }
        reconciledCount += 1;
      }
    }
  }

  return reconciledCount;
}
