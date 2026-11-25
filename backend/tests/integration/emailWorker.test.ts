import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { EmailLogEvent, EmailStatus } from '@prisma/client';
import { Queue, UnrecoverableError, type Worker } from 'bullmq';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import {
  enqueueScheduledEmail,
  getBullmqConnectionOptions,
  reconcilePendingEmails,
  removeScheduledEmailJob,
  type EmailJobData,
} from '../../src/queues/emailQueue';
import { createEmailWorker, processEmailJob } from '../../src/workers/emailWorker';
import {
  closeRateLimiter,
  RedisRateLimiter,
} from '../../src/services/rateLimiterService';
import type {
  EmailDeliveryPayload,
  EmailDeliveryProvider,
  EmailDeliveryResult,
} from '../../src/services/emailDeliveryService';

const testRunId = `worker-int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const testQueueName = `reachinbox-test-queue-${testRunId}`;

async function waitForCondition(
  predicate: () => Promise<boolean>,
  timeoutMs = 10_000,
  intervalMs = 100,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe('BullMQ Delayed Jobs & Worker - Integration Tests', () => {
  let userId: string;
  let queue: Queue<EmailJobData>;
  const activeWorkers: Worker<EmailJobData>[] = [];

  beforeAll(async () => {
    await connectDatabase();
    const user = await prisma.user.create({
      data: {
        email: `worker-owner-${testRunId}@example.com`,
        name: 'Worker Test Owner',
      },
    });
    userId = user.id;

    queue = new Queue<EmailJobData>(testQueueName, {
      connection: getBullmqConnectionOptions(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 50 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    });
  });

  afterEach(async () => {
    while (activeWorkers.length > 0) {
      const w = activeWorkers.pop();
      if (w) {
        await w.close();
      }
    }
    await queue.obliterate({ force: true });
  });

  afterAll(async () => {
    await closeRateLimiter();
    await queue.close();
    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await disconnectDatabase();
  });

  it('should delay execution until scheduledAt and transition status to SENT', async () => {
    const campaign = await prisma.campaign.create({
      data: {
        userId,
        name: `Delayed Campaign ${testRunId}`,
        subject: 'Delayed Subject',
        bodyHtml: '<p>Delayed</p>',
        totalRecipients: 1,
      },
    });

    const scheduledAt = new Date(Date.now() + 500);
    const email = await prisma.scheduledEmail.create({
      data: {
        userId,
        campaignId: campaign.id,
        recipientEmail: `delayed-${testRunId}@example.com`,
        subject: 'Delayed Subject',
        bodyHtml: '<p>Delayed</p>',
        status: EmailStatus.PENDING,
        scheduledAt,
        idempotencyKey: `delayed-${testRunId}`,
      },
    });

    const jobId = await enqueueScheduledEmail(email, queue);
    await prisma.scheduledEmail.update({
      where: { id: email.id },
      data: { status: EmailStatus.QUEUED, bullmqJobId: jobId },
    });

    const job = await queue.getJob(jobId);
    expect(job).toBeDefined();
    expect(await job?.getState()).toBe('delayed');

    const delivered: string[] = [];
    const provider: EmailDeliveryProvider = {
      async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
        delivered.push(payload.scheduledEmailId);
        return { messageId: `<msg-${payload.scheduledEmailId}>`, acceptedAt: new Date() };
      },
    };

    const worker = createEmailWorker({
      queueName: testQueueName,
      concurrency: 2,
      deliveryProvider: provider,
    });
    activeWorkers.push(worker);

    await waitForCondition(async () => {
      const updated = await prisma.scheduledEmail.findUnique({ where: { id: email.id } });
      return updated?.status === EmailStatus.SENT;
    });

    expect(delivered).toEqual([email.id]);
    const finalEmail = await prisma.scheduledEmail.findUnique({
      where: { id: email.id },
    });
    expect(finalEmail?.sentAt).not.toBeNull();
    expect(finalEmail?.messageId).toBe(`<msg-${email.id}>`);

    const updatedCampaign = await prisma.campaign.findUnique({
      where: { id: campaign.id },
    });
    expect(updatedCampaign?.sentCount).toBe(1);
  });

  it('should retry failed jobs with exponential backoff and mark FAILED when attempts are exhausted', async () => {
    const emailRetrySuccess = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `retry-ok-${testRunId}@example.com`,
        subject: 'Retry Success',
        bodyHtml: '<p>Retry</p>',
        status: EmailStatus.QUEUED,
        scheduledAt: new Date(),
        idempotencyKey: `retry-ok-${testRunId}`,
      },
    });

    const emailAlwaysFail = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `retry-fail-${testRunId}@example.com`,
        subject: 'Retry Fail',
        bodyHtml: '<p>Fail</p>',
        status: EmailStatus.QUEUED,
        scheduledAt: new Date(),
        idempotencyKey: `retry-fail-${testRunId}`,
      },
    });

    let successAttempts = 0;
    const provider: EmailDeliveryProvider = {
      async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
        if (payload.scheduledEmailId === emailRetrySuccess.id) {
          successAttempts += 1;
          if (successAttempts === 1) {
            throw new Error('Transient SMTP timeout');
          }
          return { messageId: '<retry-ok-msg>', acceptedAt: new Date() };
        }
        throw new Error('Permanent delivery failure');
      },
    };

    const worker = createEmailWorker({
      queueName: testQueueName,
      concurrency: 2,
      deliveryProvider: provider,
    });
    activeWorkers.push(worker);

    await queue.add(
      'send-email',
      { scheduledEmailId: emailRetrySuccess.id },
      {
        jobId: emailRetrySuccess.id,
        attempts: 3,
        backoff: { type: 'exponential', delay: 40 },
      },
    );

    await queue.add(
      'send-email',
      { scheduledEmailId: emailAlwaysFail.id },
      {
        jobId: emailAlwaysFail.id,
        attempts: 2,
        backoff: { type: 'exponential', delay: 40 },
      },
    );

    await waitForCondition(async () => {
      const a = await prisma.scheduledEmail.findUnique({
        where: { id: emailRetrySuccess.id },
      });
      const b = await prisma.scheduledEmail.findUnique({
        where: { id: emailAlwaysFail.id },
      });
      return a?.status === EmailStatus.SENT && b?.status === EmailStatus.FAILED;
    });

    const retriedLogs = await prisma.emailLog.findMany({
      where: { scheduledEmailId: emailRetrySuccess.id, event: EmailLogEvent.RETRIED },
    });
    expect(retriedLogs.length).toBeGreaterThanOrEqual(1);

    const failedRecord = await prisma.scheduledEmail.findUnique({
      where: { id: emailAlwaysFail.id },
    });
    expect(failedRecord?.retryCount).toBe(2);
    expect(failedRecord?.lastError).toBe('Permanent delivery failure');
    expect(failedRecord?.failedAt).not.toBeNull();
  });

  it('should execute jobs concurrently according to configured concurrency', async () => {
    const emails = await Promise.all(
      [1, 2, 3].map((idx) =>
        prisma.scheduledEmail.create({
          data: {
            userId,
            recipientEmail: `conc-${idx}-${testRunId}@example.com`,
            subject: `Concurrent ${idx}`,
            bodyHtml: '<p>Hi</p>',
            status: EmailStatus.QUEUED,
            scheduledAt: new Date(),
            idempotencyKey: `conc-${idx}-${testRunId}`,
          },
        }),
      ),
    );

    let inFlight = 0;
    let maxInFlight = 0;
    const provider: EmailDeliveryProvider = {
      async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 120));
        inFlight -= 1;
        return {
          messageId: `<conc-${payload.scheduledEmailId}>`,
          acceptedAt: new Date(),
        };
      },
    };

    const worker = createEmailWorker({
      queueName: testQueueName,
      concurrency: 3,
      rateLimiter: null,
      deliveryProvider: provider,
    });
    activeWorkers.push(worker);

    for (const email of emails) {
      await enqueueScheduledEmail(email, queue);
    }

    await waitForCondition(async () => {
      const rows = await prisma.scheduledEmail.findMany({
        where: { id: { in: emails.map((e) => e.id) } },
      });
      return rows.every((r) => r.status === EmailStatus.SENT);
    });

    expect(maxInFlight).toBeGreaterThanOrEqual(2);
  });

  it('should prevent duplicate BullMQ jobs and prevent double-sending already SENT emails', async () => {
    const email = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `dup-job-${testRunId}@example.com`,
        subject: 'Duplicate Prevention',
        bodyHtml: '<p>Once</p>',
        status: EmailStatus.PENDING,
        scheduledAt: new Date(Date.now() + 10_000),
        idempotencyKey: `dup-job-${testRunId}`,
      },
    });

    const jobId1 = await enqueueScheduledEmail(email, queue);
    const jobId2 = await enqueueScheduledEmail(email, queue);
    expect(jobId1).toBe(email.id);
    expect(jobId2).toBe(email.id);

    const counts = await queue.getJobCounts('delayed', 'waiting');
    expect((counts.delayed ?? 0) + (counts.waiting ?? 0)).toBe(1);

    // Mark SENT and ensure processEmailJob is a no-op
    await prisma.scheduledEmail.update({
      where: { id: email.id },
      data: { status: EmailStatus.SENT, sentAt: new Date() },
    });

    let sendCalls = 0;
    await processEmailJob(
      { data: { scheduledEmailId: email.id }, attemptsMade: 0, opts: {} },
      {
        async sendEmail(): Promise<EmailDeliveryResult> {
          sendCalls += 1;
          return { messageId: '<should-not-send>', acceptedAt: new Date() };
        },
      },
    );
    expect(sendCalls).toBe(0);
  });

  it('should reconcile pending DB records on restart and prevent execution of cancelled jobs', async () => {
    const pendingEmail = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `recover-${testRunId}@example.com`,
        subject: 'Recover Me',
        bodyHtml: '<p>Recover</p>',
        status: EmailStatus.PENDING,
        scheduledAt: new Date(),
        idempotencyKey: `recover-${testRunId}`,
      },
    });

    const cancelledEmail = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `cancel-worker-${testRunId}@example.com`,
        subject: 'Cancel Me',
        bodyHtml: '<p>Cancel</p>',
        status: EmailStatus.PENDING,
        scheduledAt: new Date(Date.now() + 5000),
        idempotencyKey: `cancel-worker-${testRunId}`,
      },
    });

    await enqueueScheduledEmail(cancelledEmail, queue);
    await prisma.scheduledEmail.update({
      where: { id: cancelledEmail.id },
      data: { status: EmailStatus.CANCELLED },
    });
    const removed = await removeScheduledEmailJob(cancelledEmail.id, queue);
    expect(removed).toBe(true);
    expect(await queue.getJob(cancelledEmail.id)).toBeUndefined();

    // Simulate startup reconciliation
    const reconciled = await reconcilePendingEmails(queue);
    expect(reconciled).toBeGreaterThanOrEqual(1);

    const sentIds: string[] = [];
    const worker = createEmailWorker({
      queueName: testQueueName,
      concurrency: 2,
      deliveryProvider: {
        async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
          sentIds.push(payload.scheduledEmailId);
          return {
            messageId: `<rec-${payload.scheduledEmailId}>`,
            acceptedAt: new Date(),
          };
        },
      },
    });
    activeWorkers.push(worker);

    await waitForCondition(async () => {
      const updated = await prisma.scheduledEmail.findUnique({
        where: { id: pendingEmail.id },
      });
      return updated?.status === EmailStatus.SENT;
    });

    expect(sentIds).toContain(pendingEmail.id);
    expect(sentIds).not.toContain(cancelledEmail.id);

    // Graceful shutdown verification
    expect(worker.isRunning()).toBe(true);
    await worker.close();
    activeWorkers.pop();
    expect(worker.isRunning()).toBe(false);
  });

  it('should recover an interrupted SENDING email on worker restart without losing the job', async () => {
    const interrupted = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `interrupted-${testRunId}@example.com`,
        subject: 'Interrupted Processing',
        bodyHtml: '<p>Recover SENDING</p>',
        status: EmailStatus.SENDING,
        scheduledAt: new Date(),
        idempotencyKey: `interrupted-${testRunId}`,
      },
    });

    // Simulate BullMQ job waiting after worker crash (job exists in waiting state while DB row is SENDING)
    await enqueueScheduledEmail(interrupted, queue);
    const reconciled = await reconcilePendingEmails(queue);
    expect(reconciled).toBeGreaterThanOrEqual(1);

    const afterReconcile = await prisma.scheduledEmail.findUnique({
      where: { id: interrupted.id },
    });
    expect(afterReconcile?.status).toBe(EmailStatus.QUEUED);

    const worker = createEmailWorker({
      queueName: testQueueName,
      concurrency: 1,
      deliveryProvider: {
        async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
          return {
            messageId: `<int-${payload.scheduledEmailId}>`,
            acceptedAt: new Date(),
          };
        },
      },
    });
    activeWorkers.push(worker);

    await waitForCondition(async () => {
      const updated = await prisma.scheduledEmail.findUnique({
        where: { id: interrupted.id },
      });
      return updated?.status === EmailStatus.SENT;
    });
  });

  it('should not execute delivery if email is CANCELLED while worker is claiming it', async () => {
    const email = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `race-cancel-${testRunId}@example.com`,
        subject: 'Cancel Race',
        bodyHtml: '<p>Cancel Race</p>',
        status: EmailStatus.CANCELLED,
        scheduledAt: new Date(),
        idempotencyKey: `race-cancel-${testRunId}`,
      },
    });

    let sendCalled = false;
    await processEmailJob(
      { data: { scheduledEmailId: email.id }, attemptsMade: 0, opts: {} },
      {
        async sendEmail(): Promise<EmailDeliveryResult> {
          sendCalled = true;
          return { messageId: '<never>', acceptedAt: new Date() };
        },
      },
    );

    expect(sendCalled).toBe(false);
  });

  it('should persist previewUrl in EmailLog metadata and fail immediately on UnrecoverableError (invalid credentials)', async () => {
    const emailOk = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `preview-${testRunId}@example.com`,
        subject: 'Preview URL Test',
        bodyHtml: '<p>Preview</p>',
        status: EmailStatus.QUEUED,
        scheduledAt: new Date(),
        idempotencyKey: `preview-${testRunId}`,
      },
    });

    await processEmailJob(
      { data: { scheduledEmailId: emailOk.id }, attemptsMade: 0, opts: { attempts: 3 } },
      {
        async sendEmail(): Promise<EmailDeliveryResult> {
          return {
            messageId: '<ethereal-preview-1>',
            acceptedAt: new Date(),
            previewUrl: 'https://ethereal.email/message/preview-1',
          };
        },
      },
      { rateLimiter: null },
    );

    const sentLog = await prisma.emailLog.findFirst({
      where: { scheduledEmailId: emailOk.id, event: EmailLogEvent.SENT },
    });
    expect(sentLog?.details).toContain('https://ethereal.email/message/preview-1');
    expect(sentLog?.metadata).toMatchObject({
      messageId: '<ethereal-preview-1>',
      previewUrl: 'https://ethereal.email/message/preview-1',
    });

    const emailBadCreds = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `bad-creds-${testRunId}@example.com`,
        subject: 'Invalid Creds Test',
        bodyHtml: '<p>Bad creds</p>',
        status: EmailStatus.QUEUED,
        scheduledAt: new Date(),
        idempotencyKey: `bad-creds-${testRunId}`,
      },
    });

    await expect(
      processEmailJob(
        {
          data: { scheduledEmailId: emailBadCreds.id },
          attemptsMade: 0,
          opts: { attempts: 3 },
        },
        {
          async sendEmail(): Promise<EmailDeliveryResult> {
            throw new UnrecoverableError('SMTP authentication failed: Invalid login');
          },
        },
        { rateLimiter: null },
      ),
    ).rejects.toBeInstanceOf(UnrecoverableError);

    const failedRecord = await prisma.scheduledEmail.findUnique({
      where: { id: emailBadCreds.id },
    });
    expect(failedRecord?.status).toBe(EmailStatus.FAILED);
    expect(failedRecord?.lastError).toContain('SMTP authentication failed');
  });

  it('should record SMTP acceptance ambiguity if DB update fails after sendMail succeeds', async () => {
    const campaign = await prisma.campaign.create({
      data: {
        userId,
        name: `Post-SMTP Fail ${testRunId}`,
        subject: 'Post-SMTP DB Failure',
        bodyHtml: '<p>Test</p>',
        totalRecipients: 1,
      },
    });

    const email = await prisma.scheduledEmail.create({
      data: {
        userId,
        campaignId: campaign.id,
        recipientEmail: `db-fail-after-smtp-${testRunId}@example.com`,
        subject: 'Post-SMTP DB Failure',
        bodyHtml: '<p>Test</p>',
        status: EmailStatus.QUEUED,
        scheduledAt: new Date(),
        idempotencyKey: `db-fail-after-smtp-${testRunId}`,
      },
    });

    await expect(
      processEmailJob(
        { data: { scheduledEmailId: email.id }, attemptsMade: 0, opts: { attempts: 3 } },
        {
          async sendEmail(): Promise<EmailDeliveryResult> {
            // Delete campaign mid-flight so tx.campaign.update fails after SMTP accepts
            await prisma.campaign.delete({ where: { id: campaign.id } });
            return {
              messageId: '<smtp-accepted-then-db-failed>',
              acceptedAt: new Date(),
            };
          },
        },
        { rateLimiter: null },
      ),
    ).rejects.toThrow();

    const updated = await prisma.scheduledEmail.findUnique({ where: { id: email.id } });
    expect(updated?.status).not.toBe(EmailStatus.SENT);
    expect(updated?.lastError).toContain(
      'SMTP accepted (<smtp-accepted-then-db-failed>)',
    );
  });

  it('should defer BullMQ job with RATE_LIMITED status and deliver after window rollover without creating duplicate jobs', async () => {
    const shortLimiter = new RedisRateLimiter({
      keyPrefix: `reachinbox:test:worker-rl:${testRunId}`,
      windowMs: 1200,
    });

    const campaign = await prisma.campaign.create({
      data: {
        userId,
        name: `Rate Limited Campaign ${testRunId}`,
        subject: 'Rate Limited',
        bodyHtml: '<p>RL</p>',
        hourlyLimit: 1,
        delayBetweenEmailsMs: 0,
        totalRecipients: 1,
      },
    });

    // Pre-exhaust the current window deterministically so the queued job must defer
    await shortLimiter.acquireSendSlot({
      senderKey: userId,
      campaignKey: campaign.id,
      senderHourlyLimit: 50,
      campaignHourlyLimit: 1,
      globalHourlyLimit: 200,
      minDelayMs: 0,
    });

    const e1 = await prisma.scheduledEmail.create({
      data: {
        userId,
        campaignId: campaign.id,
        recipientEmail: `rl-1-${testRunId}@example.com`,
        subject: 'RL 1',
        bodyHtml: '<p>1</p>',
        status: EmailStatus.QUEUED,
        scheduledAt: new Date(),
        idempotencyKey: `rl-1-det-${testRunId}`,
      },
    });

    const worker = createEmailWorker({
      queueName: testQueueName,
      concurrency: 1,
      rateLimiter: shortLimiter,
      deliveryProvider: {
        async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
          return {
            messageId: `<rl-${payload.scheduledEmailId}>`,
            acceptedAt: new Date(),
          };
        },
      },
    });
    activeWorkers.push(worker);

    await enqueueScheduledEmail(e1, queue);

    await waitForCondition(async () => {
      const r1 = await prisma.scheduledEmail.findUnique({ where: { id: e1.id } });
      return r1?.status === EmailStatus.SENT;
    }, 15_000);

    const rateLimitedLogs = await prisma.emailLog.findMany({
      where: {
        scheduledEmailId: e1.id,
        event: EmailLogEvent.RATE_LIMITED,
      },
    });
    expect(rateLimitedLogs.length).toBeGreaterThanOrEqual(1);

    await shortLimiter.close();
  });

  it('should coordinate minimum sending delay across multiple concurrent workers', async () => {
    const delayLimiter = new RedisRateLimiter({
      keyPrefix: `reachinbox:test:multi-worker:${testRunId}`,
      windowMs: 60_000,
    });

    const campaign = await prisma.campaign.create({
      data: {
        userId,
        name: `Multi Worker Delay ${testRunId}`,
        subject: 'Delay Spacing',
        bodyHtml: '<p>Spacing</p>',
        hourlyLimit: 50,
        delayBetweenEmailsMs: 300,
        totalRecipients: 2,
      },
    });

    const [e1, e2] = await Promise.all([
      prisma.scheduledEmail.create({
        data: {
          userId,
          campaignId: campaign.id,
          recipientEmail: `mw-1-${testRunId}@example.com`,
          subject: 'MW 1',
          bodyHtml: '<p>1</p>',
          status: EmailStatus.QUEUED,
          scheduledAt: new Date(),
          idempotencyKey: `mw-1-${testRunId}`,
        },
      }),
      prisma.scheduledEmail.create({
        data: {
          userId,
          campaignId: campaign.id,
          recipientEmail: `mw-2-${testRunId}@example.com`,
          subject: 'MW 2',
          bodyHtml: '<p>2</p>',
          status: EmailStatus.QUEUED,
          scheduledAt: new Date(),
          idempotencyKey: `mw-2-${testRunId}`,
        },
      }),
    ]);

    const sendTimestamps: number[] = [];
    const provider: EmailDeliveryProvider = {
      async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
        const ts = Date.now();
        sendTimestamps.push(ts);
        return {
          messageId: `<mw-${payload.scheduledEmailId}>`,
          acceptedAt: new Date(ts),
        };
      },
    };

    const worker1 = createEmailWorker({
      queueName: testQueueName,
      concurrency: 1,
      rateLimiter: delayLimiter,
      deliveryProvider: provider,
    });
    const worker2 = createEmailWorker({
      queueName: testQueueName,
      concurrency: 1,
      rateLimiter: delayLimiter,
      deliveryProvider: provider,
    });
    activeWorkers.push(worker1, worker2);

    await enqueueScheduledEmail(e1, queue);
    await enqueueScheduledEmail(e2, queue);

    await waitForCondition(async () => {
      const r1 = await prisma.scheduledEmail.findUnique({ where: { id: e1.id } });
      const r2 = await prisma.scheduledEmail.findUnique({ where: { id: e2.id } });
      return r1?.status === EmailStatus.SENT && r2?.status === EmailStatus.SENT;
    }, 15_000);

    expect(sendTimestamps).toHaveLength(2);
    const sorted = [...sendTimestamps].sort((a, b) => a - b);
    expect(sorted[1]! - sorted[0]!).toBeGreaterThanOrEqual(250);

    await delayLimiter.close();
  });

  it('should support cancellation and restart reconciliation of RATE_LIMITED jobs', async () => {
    const cancelledRateLimited = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `cancel-rl-${testRunId}@example.com`,
        subject: 'Cancel Rate Limited',
        bodyHtml: '<p>Cancel RL</p>',
        status: EmailStatus.RATE_LIMITED,
        scheduledAt: new Date(Date.now() + 5000),
        idempotencyKey: `cancel-rl-${testRunId}`,
      },
    });
    await enqueueScheduledEmail(cancelledRateLimited, queue);

    // Cancel RATE_LIMITED email and remove queued job
    await prisma.scheduledEmail.update({
      where: { id: cancelledRateLimited.id },
      data: { status: EmailStatus.CANCELLED },
    });
    const removed = await removeScheduledEmailJob(cancelledRateLimited.id, queue);
    expect(removed).toBe(true);

    // Restart reconciliation on a RATE_LIMITED email whose job was lost
    const lostRateLimited = await prisma.scheduledEmail.create({
      data: {
        userId,
        recipientEmail: `reconcile-rl-${testRunId}@example.com`,
        subject: 'Reconcile Rate Limited',
        bodyHtml: '<p>Reconcile RL</p>',
        status: EmailStatus.RATE_LIMITED,
        scheduledAt: new Date(),
        idempotencyKey: `reconcile-rl-${testRunId}`,
      },
    });

    const reconciled = await reconcilePendingEmails(queue);
    expect(reconciled).toBeGreaterThanOrEqual(1);
    const reQueuedJob = await queue.getJob(lostRateLimited.id);
    expect(reQueuedJob).toBeDefined();
  });
});
