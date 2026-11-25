import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  Prisma,
  SenderProvider,
  CampaignStatus,
  EmailStatus,
  EmailLogEvent,
} from '@prisma/client';
import {
  prisma,
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
} from '../../src/config/database';

const testRunId = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

describe('Database & Prisma Schema - Integration Tests', () => {
  beforeAll(async () => {
    await connectDatabase();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await disconnectDatabase();
  });

  it('should connect to PostgreSQL and pass checkDatabaseHealth()', async () => {
    const healthy = await checkDatabaseHealth();
    expect(healthy).toBe(true);
  });

  it('should verify expected tables and indexes exist in PostgreSQL', async () => {
    const indexes = await prisma.$queryRaw<
      Array<{ tablename: string; indexname: string }>
    >`
      SELECT tablename, indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
    `;

    const indexNames = indexes.map((idx) => idx.indexname);
    expect(indexNames.some((n) => n.includes('users_email'))).toBe(true);
    expect(indexNames.some((n) => n.includes('scheduled_emails_idempotencyKey'))).toBe(
      true,
    );
    expect(
      indexNames.some((n) => n.includes('scheduled_emails_status_scheduledAt')),
    ).toBe(true);
    expect(indexNames.some((n) => n.includes('campaigns_userId_status'))).toBe(true);
    expect(
      indexNames.some((n) => n.includes('email_logs_scheduledEmailId_createdAt')),
    ).toBe(true);
  });

  describe('Models, Relationships & Cascades', () => {
    it('should create and relate User, SenderAccount, Campaign, ScheduledEmail, EmailLog, and SlackIntegration', async () => {
      const user = await prisma.user.create({
        data: {
          email: `owner-${testRunId}@example.com`,
          name: 'Test Owner',
          googleId: `google-${testRunId}`,
        },
      });

      const sender = await prisma.senderAccount.create({
        data: {
          userId: user.id,
          email: `sender-${testRunId}@example.com`,
          displayName: 'Test Sender',
          provider: SenderProvider.GMAIL,
          maxEmailsPerHour: 100,
        },
      });

      const campaign = await prisma.campaign.create({
        data: {
          userId: user.id,
          senderAccountId: sender.id,
          name: `Campaign ${testRunId}`,
          subject: 'Hello from ReachInbox',
          bodyHtml: '<p>Test email body</p>',
          status: CampaignStatus.SCHEDULED,
          totalRecipients: 1,
        },
      });

      const scheduledEmail = await prisma.scheduledEmail.create({
        data: {
          userId: user.id,
          campaignId: campaign.id,
          senderAccountId: sender.id,
          recipientEmail: `recipient-${testRunId}@example.com`,
          recipientName: 'Recipient',
          subject: campaign.subject,
          bodyHtml: campaign.bodyHtml,
          status: EmailStatus.PENDING,
          scheduledAt: new Date(Date.now() + 60_000),
          idempotencyKey: `idem-rel-${testRunId}`,
          bullmqJobId: `job-rel-${testRunId}`,
        },
      });

      const log = await prisma.emailLog.create({
        data: {
          scheduledEmailId: scheduledEmail.id,
          userId: user.id,
          event: EmailLogEvent.CREATED,
          details: 'Scheduled for delivery',
          metadata: { attempt: 0 },
        },
      });

      const slack = await prisma.slackIntegration.create({
        data: {
          userId: user.id,
          teamId: `T-${testRunId}`,
          teamName: 'Test Workspace',
          channelId: 'C12345',
          channelName: '#notifications',
          accessToken: 'xoxb-placeholder-token',
        },
      });

      const loadedUser = await prisma.user.findUnique({
        where: { id: user.id },
        include: {
          senderAccounts: true,
          campaigns: true,
          scheduledEmails: { include: { logs: true } },
          slackIntegration: true,
        },
      });

      expect(loadedUser).not.toBeNull();
      expect(loadedUser?.senderAccounts).toHaveLength(1);
      expect(loadedUser?.campaigns).toHaveLength(1);
      expect(loadedUser?.scheduledEmails).toHaveLength(1);
      expect(loadedUser?.scheduledEmails[0]?.logs[0]?.id).toBe(log.id);
      expect(loadedUser?.slackIntegration?.id).toBe(slack.id);
    });

    it('should preserve ScheduledEmail (SetNull) when Campaign is deleted, and cascade EmailLog on ScheduledEmail delete', async () => {
      const user = await prisma.user.create({
        data: { email: `cascade-${testRunId}@example.com` },
      });

      const campaign = await prisma.campaign.create({
        data: {
          userId: user.id,
          name: 'Temp Campaign',
          subject: 'Subject',
          bodyHtml: '<p>Body</p>',
        },
      });

      const email = await prisma.scheduledEmail.create({
        data: {
          userId: user.id,
          campaignId: campaign.id,
          recipientEmail: `keep-${testRunId}@example.com`,
          subject: 'Subject',
          bodyHtml: '<p>Body</p>',
          scheduledAt: new Date(),
          idempotencyKey: `idem-cascade-${testRunId}`,
        },
      });

      await prisma.emailLog.create({
        data: {
          scheduledEmailId: email.id,
          event: EmailLogEvent.CREATED,
        },
      });

      await prisma.campaign.delete({ where: { id: campaign.id } });

      const emailAfterCampaignDelete = await prisma.scheduledEmail.findUnique({
        where: { id: email.id },
      });
      expect(emailAfterCampaignDelete).not.toBeNull();
      expect(emailAfterCampaignDelete?.campaignId).toBeNull();

      await prisma.scheduledEmail.delete({ where: { id: email.id } });
      const logsAfterEmailDelete = await prisma.emailLog.findMany({
        where: { scheduledEmailId: email.id },
      });
      expect(logsAfterEmailDelete).toHaveLength(0);
    });
  });

  describe('Constraints & Idempotency Rules', () => {
    it('should enforce unique email and googleId on User', async () => {
      const email = `uniq-user-${testRunId}@example.com`;
      const googleId = `uniq-gid-${testRunId}`;
      await prisma.user.create({ data: { email, googleId } });

      await expect(prisma.user.create({ data: { email } })).rejects.toThrow(
        Prisma.PrismaClientKnownRequestError,
      );

      await expect(
        prisma.user.create({
          data: { email: `other-${testRunId}@example.com`, googleId },
        }),
      ).rejects.toThrow(Prisma.PrismaClientKnownRequestError);
    });

    it('should enforce composite unique (userId, email) on SenderAccount', async () => {
      const user = await prisma.user.create({
        data: { email: `sender-uniq-${testRunId}@example.com` },
      });

      await prisma.senderAccount.create({
        data: { userId: user.id, email: 'dup@example.com' },
      });

      await expect(
        prisma.senderAccount.create({
          data: { userId: user.id, email: 'dup@example.com' },
        }),
      ).rejects.toThrow(Prisma.PrismaClientKnownRequestError);
    });

    it('should enforce foreign key constraint when creating ScheduledEmail for non-existent user', async () => {
      await expect(
        prisma.scheduledEmail.create({
          data: {
            userId: '00000000-0000-0000-0000-000000000000',
            recipientEmail: 'nobody@example.com',
            subject: 'Subj',
            bodyHtml: '<p>Body</p>',
            scheduledAt: new Date(),
            idempotencyKey: `idem-fk-${testRunId}`,
          },
        }),
      ).rejects.toThrow(Prisma.PrismaClientKnownRequestError);
    });

    it('should enforce idempotencyKey uniqueness and support idempotent upsert', async () => {
      const user = await prisma.user.create({
        data: { email: `idem-user-${testRunId}@example.com` },
      });
      const idempotencyKey = `idem-key-${testRunId}`;

      const first = await prisma.scheduledEmail.create({
        data: {
          userId: user.id,
          recipientEmail: 'target@example.com',
          subject: 'Idempotent Email',
          bodyHtml: '<p>Hello</p>',
          scheduledAt: new Date(),
          idempotencyKey,
        },
      });

      // Duplicate insert must fail with P2002
      await expect(
        prisma.scheduledEmail.create({
          data: {
            userId: user.id,
            recipientEmail: 'target@example.com',
            subject: 'Idempotent Email',
            bodyHtml: '<p>Hello</p>',
            scheduledAt: new Date(),
            idempotencyKey,
          },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });

      // Idempotent upsert returns the existing record without creating a duplicate
      const upserted = await prisma.scheduledEmail.upsert({
        where: { idempotencyKey },
        update: {},
        create: {
          userId: user.id,
          recipientEmail: 'target@example.com',
          subject: 'Idempotent Email',
          bodyHtml: '<p>Hello</p>',
          scheduledAt: new Date(),
          idempotencyKey,
        },
      });

      expect(upserted.id).toBe(first.id);
    });
  });
});
