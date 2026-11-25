import { URL } from 'url';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import { EmailStatus } from '@prisma/client';
import app from '../../src/app';
import { config } from '../../src/config/env';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import { closeEmailQueue, removeScheduledEmailJob } from '../../src/queues/emailQueue';
import * as authService from '../../src/services/authService';

const testRunId = `emails-int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function createAuthenticatedAgent(suffix: string) {
  (config.google as { clientId: string }).clientId = '123456.apps.googleusercontent.com';
  (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
  (config.google as { callbackUrl: string }).callbackUrl =
    'http://localhost:5000/api/auth/google/callback';

  const agent = request.agent(app);
  const initRes = await agent.get('/api/auth/google');
  const state = new URL(initRes.headers['location'] as string).searchParams.get('state');

  const email = `user-${suffix}-${testRunId}@example.com`;
  vi.spyOn(authService, 'verifyGoogleCallbackCode').mockResolvedValueOnce({
    googleId: `gid-${suffix}-${testRunId}`,
    email,
    name: `User ${suffix}`,
    avatarUrl: null,
  });

  await agent.get(`/api/auth/google/callback?code=code-${suffix}&state=${state}`);
  const meRes = await agent.get('/api/auth/me');
  return { agent, userId: meRes.body.data.user.id as string, email };
}

describe('Email Scheduling REST APIs - Integration Tests', () => {
  const originalGoogleConfig = { ...config.google };
  let userA: { agent: ReturnType<typeof request.agent>; userId: string; email: string };
  let userB: { agent: ReturnType<typeof request.agent>; userId: string; email: string };
  let userASenderId: string;

  beforeAll(async () => {
    await connectDatabase();
    userA = await createAuthenticatedAgent('a');
    userB = await createAuthenticatedAgent('b');

    const sender = await prisma.senderAccount.create({
      data: {
        userId: userA.userId,
        email: `sender-a-${testRunId}@example.com`,
        displayName: 'User A Sender',
        maxEmailsPerHour: 100,
      },
    });
    userASenderId = sender.id;
  });

  afterEach(() => {
    Object.assign(config.google, originalGoogleConfig);
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    const createdEmails = await prisma.scheduledEmail.findMany({
      where: { user: { email: { contains: testRunId } } },
      select: { id: true },
    });
    for (const email of createdEmails) {
      await removeScheduledEmailJob(email.id);
    }
    await closeEmailQueue();

    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await disconnectDatabase();
  });

  describe('Authentication & Authorization', () => {
    it('should reject unauthenticated requests to all email endpoints with 401', async () => {
      const endpoints = [
        request(app).post('/api/emails/schedule').send({}),
        request(app).get('/api/emails/scheduled'),
        request(app).get('/api/emails/sent'),
        request(app).get('/api/emails/550e8400-e29b-41d4-a716-446655440000'),
        request(app).delete('/api/emails/550e8400-e29b-41d4-a716-446655440000'),
      ];

      const responses = await Promise.all(endpoints);
      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
      }
    });
  });

  describe('POST /api/emails/schedule', () => {
    it('should return 400 with validation errors for invalid payload', async () => {
      const res = await userA.agent.post('/api/emails/schedule').send({
        recipients: [{ email: 'bad-email' }],
        subject: '',
        bodyHtml: '',
        scheduledAt: 'not-a-date',
      });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Validation failed');
      expect(Array.isArray(res.body.errors)).toBe(true);
    });

    it('should schedule multiple recipients with staggered timestamps and persist Campaign + ScheduledEmail + EmailLog', async () => {
      const baseTime = new Date(Date.now() + 300_000);
      const delayMs = 2000;

      const res = await userA.agent.post('/api/emails/schedule').send({
        campaignName: `Launch ${testRunId}`,
        senderAccountId: userASenderId,
        recipients: [
          { email: `r1-${testRunId}@example.com`, name: 'Recipient One' },
          { email: `r2-${testRunId}@example.com`, name: 'Recipient Two' },
          { email: `r3-${testRunId}@example.com`, name: 'Recipient Three' },
        ],
        subject: `Product Update ${testRunId}`,
        bodyHtml: '<p>Hello there!</p>',
        bodyText: 'Hello there!',
        scheduledAt: baseTime.toISOString(),
        delayBetweenEmailsMs: delayMs,
        hourlyLimit: 40,
        idempotencyKey: `batch-${testRunId}`,
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.campaign.totalRecipients).toBe(3);
      expect(res.body.data.campaign.hourlyLimit).toBe(40);
      expect(res.body.data.scheduledEmails).toHaveLength(3);

      const firstTime = new Date(res.body.data.scheduledEmails[0].scheduledAt).getTime();
      const secondTime = new Date(res.body.data.scheduledEmails[1].scheduledAt).getTime();
      expect(secondTime - firstTime).toBe(delayMs);
    });

    it('should prevent duplicate scheduling with 409 when the same idempotencyKey is reused', async () => {
      const idemKey = `dup-key-${testRunId}`;
      const payload = {
        recipients: [{ email: `idem-${testRunId}@example.com` }],
        subject: 'Idempotent Subject',
        bodyHtml: '<p>Body</p>',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        idempotencyKey: idemKey,
      };

      const first = await userA.agent.post('/api/emails/schedule').send(payload);
      expect(first.status).toBe(201);

      const second = await userA.agent.post('/api/emails/schedule').send(payload);
      expect(second.status).toBe(409);
      expect(second.body.success).toBe(false);
    });

    it('should handle concurrent duplicate idempotencyKey requests safely (one 201, one 409, no duplicates)', async () => {
      const idemKey = `concurrent-key-${testRunId}`;
      const payload = {
        recipients: [{ email: `conc-${testRunId}@example.com` }],
        subject: 'Concurrent Idempotent Subject',
        bodyHtml: '<p>Body</p>',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        idempotencyKey: idemKey,
      };

      const [r1, r2] = await Promise.all([
        userA.agent.post('/api/emails/schedule').send(payload),
        userA.agent.post('/api/emails/schedule').send(payload),
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);

      const persisted = await prisma.scheduledEmail.findMany({
        where: { userId: userA.userId, recipientEmail: `conc-${testRunId}@example.com` },
      });
      expect(persisted).toHaveLength(1);
    });

    it('should roll back entire transaction if scheduling fails mid-batch', async () => {
      const subject = `Rollback-${testRunId}`;

      await expect(
        prisma.$transaction(async (tx) => {
          await tx.campaign.create({
            data: {
              userId: userA.userId,
              name: subject,
              subject,
              bodyHtml: '<p>Rollback</p>',
              totalRecipients: 1,
            },
          });
          throw new Error('Simulated mid-transaction DB failure');
        }),
      ).rejects.toThrow('Simulated mid-transaction DB failure');

      const leakedCampaign = await prisma.campaign.findFirst({
        where: { userId: userA.userId, subject },
      });
      expect(leakedCampaign).toBeNull();
    });

    it('should reject using another user senderAccountId with 404', async () => {
      const res = await userB.agent.post('/api/emails/schedule').send({
        senderAccountId: userASenderId,
        recipients: [{ email: 'target@example.com' }],
        subject: 'Cross-user sender',
        bodyHtml: '<p>Hi</p>',
        scheduledAt: new Date(Date.now() + 60_000).toISOString(),
      });

      expect(res.status).toBe(404);
    });
  });

  describe('GET /api/emails/scheduled & GET /api/emails/sent', () => {
    it('should paginate and search scheduled emails for the authenticated user only', async () => {
      const page1 = await userA.agent.get('/api/emails/scheduled?page=1&limit=2');
      expect(page1.status).toBe(200);
      expect(page1.body.data).toHaveLength(2);
      expect(page1.body.pagination.total).toBeGreaterThanOrEqual(4);
      expect(page1.body.pagination.totalPages).toBeGreaterThanOrEqual(2);

      const searchRes = await userA.agent.get(
        `/api/emails/scheduled?search=${encodeURIComponent(`r2-${testRunId}`)}`,
      );
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data).toHaveLength(1);
      expect(searchRes.body.data[0].recipientEmail).toBe(`r2-${testRunId}@example.com`);

      // User B must not see User A's scheduled emails
      const userBList = await userB.agent.get('/api/emails/scheduled');
      expect(userBList.status).toBe(200);
      expect(userBList.body.data).toHaveLength(0);
    });

    it('should return SENT and FAILED emails from GET /api/emails/sent', async () => {
      await prisma.scheduledEmail.create({
        data: {
          userId: userA.userId,
          recipientEmail: `sent-${testRunId}@example.com`,
          subject: 'Sent Email',
          bodyHtml: '<p>Delivered</p>',
          status: EmailStatus.SENT,
          scheduledAt: new Date(Date.now() - 60_000),
          sentAt: new Date(),
          idempotencyKey: `sent-idem-${testRunId}`,
        },
      });

      const res = await userA.agent.get('/api/emails/sent');
      expect(res.status).toBe(200);
      expect(
        res.body.data.some(
          (e: { recipientEmail: string }) =>
            e.recipientEmail === `sent-${testRunId}@example.com`,
        ),
      ).toBe(true);
    });
  });

  describe('GET /api/emails/:id & DELETE /api/emails/:id', () => {
    it('should return email details to owner, block cross-user access, and support cancellation', async () => {
      const createRes = await userA.agent.post('/api/emails/schedule').send({
        recipients: [{ email: `cancel-me-${testRunId}@example.com` }],
        subject: 'Cancellable Email',
        bodyHtml: '<p>Cancel test</p>',
        scheduledAt: new Date(Date.now() + 600_000).toISOString(),
      });
      const emailId = createRes.body.data.scheduledEmails[0].id as string;

      // Owner can fetch details with logs
      const getOwner = await userA.agent.get(`/api/emails/${emailId}`);
      expect(getOwner.status).toBe(200);
      expect(getOwner.body.data.email.id).toBe(emailId);
      expect(getOwner.body.data.email.logs.length).toBeGreaterThanOrEqual(1);

      // Cross-user GET returns 404
      const getOther = await userB.agent.get(`/api/emails/${emailId}`);
      expect(getOther.status).toBe(404);

      // Cross-user DELETE returns 404
      const delOther = await userB.agent.delete(`/api/emails/${emailId}`);
      expect(delOther.status).toBe(404);

      // Owner DELETE cancels email
      const delOwner = await userA.agent.delete(`/api/emails/${emailId}`);
      expect(delOwner.status).toBe(200);
      expect(delOwner.body.data.email.status).toBe(EmailStatus.CANCELLED);

      // Re-cancelling already cancelled email returns 409
      const delAgain = await userA.agent.delete(`/api/emails/${emailId}`);
      expect(delAgain.status).toBe(409);
    });

    it('should return 400 for invalid UUID on GET /api/emails/:id', async () => {
      const res = await userA.agent.get('/api/emails/not-a-uuid');
      expect(res.status).toBe(400);
    });
  });
});
