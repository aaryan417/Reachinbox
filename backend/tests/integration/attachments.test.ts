import fs from 'fs/promises';
import { URL } from 'url';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { config } from '../../src/config/env';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import { closeEmailQueue } from '../../src/queues/emailQueue';
import * as authService from '../../src/services/authService';
import { processEmailJob } from '../../src/workers/emailWorker';
import type { EmailDeliveryProvider } from '../../src/services/emailDeliveryService';

const testRunId = `att-int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function loginTestUser(agent: ReturnType<typeof request.agent>, suffix: string) {
  (config.google as { clientId: string }).clientId = '123456.apps.googleusercontent.com';
  (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
  (config.google as { callbackUrl: string }).callbackUrl =
    'http://localhost:5000/api/auth/google/callback';

  const initRes = await agent.get('/api/auth/google');
  const state = new URL(initRes.headers['location'] as string).searchParams.get('state');

  vi.spyOn(authService, 'verifyGoogleCallbackCode').mockResolvedValueOnce({
    googleId: `gid-att-${suffix}-${testRunId}`,
    email: `att-${suffix}-${testRunId}@example.com`,
    name: `Attachment User ${suffix}`,
    avatarUrl: null,
  });

  await agent.get(`/api/auth/google/callback?code=code-${suffix}&state=${state}`);
}

describe('Email Attachments - Integration Tests', () => {
  const originalGoogle = { ...config.google };
  const agent = request.agent(app);

  beforeAll(async () => {
    await connectDatabase();
    await loginTestUser(agent, 'main');
  });

  afterEach(() => {
    Object.assign(config.google, originalGoogle);
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    const attachments = await prisma.emailAttachment.findMany({
      where: { campaign: { user: { email: { contains: testRunId } } } },
      select: { storagePath: true },
    });
    for (const att of attachments) {
      await fs.unlink(att.storagePath).catch(() => undefined);
    }

    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await closeEmailQueue();
    await disconnectDatabase();
  });

  it('should upload multiple attachments, persist metadata, deliver via worker, and clean up files after all recipients complete', async () => {
    const scheduleRes = await agent
      .post('/api/emails/schedule')
      .field(
        'recipients',
        JSON.stringify([
          { email: `r1-${testRunId}@example.com` },
          { email: `r2-${testRunId}@example.com` },
        ]),
      )
      .field('subject', `Attachment Campaign ${testRunId}`)
      .field('bodyHtml', '<p>Hello with attachments</p>')
      .field('scheduledAt', new Date(Date.now() + 60_000).toISOString())
      .attach('attachments', Buffer.from('hello world'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      })
      .attach('attachments', Buffer.from('%PDF-1.4 mock'), {
        filename: 'brochure.pdf',
        contentType: 'application/pdf',
      });

    expect(scheduleRes.status).toBe(201);
    const emailIds = (scheduleRes.body.data.scheduledEmails as Array<{ id: string }>).map(
      (e) => e.id,
    );
    expect(emailIds).toHaveLength(2);

    // Verify metadata via GET /api/emails/:id does NOT leak storagePath
    const detailRes = await agent.get(`/api/emails/${emailIds[0]}`);
    expect(detailRes.status).toBe(200);
    const metaAttachments = detailRes.body.data.email.campaign.attachments as Array<
      Record<string, unknown>
    >;
    expect(metaAttachments).toHaveLength(2);
    expect(metaAttachments[0]).not.toHaveProperty('storagePath');

    const storedAttachments = await prisma.emailAttachment.findMany({
      where: { campaignId: scheduleRes.body.data.campaign.id },
    });
    expect(storedAttachments).toHaveLength(2);

    // Verify files exist on disk before worker delivery
    for (const att of storedAttachments) {
      await expect(fs.access(att.storagePath)).resolves.toBeUndefined();
    }

    const sendEmail = vi.fn().mockResolvedValue({
      messageId: `<att-msg-${testRunId}@ethereal>`,
      acceptedAt: new Date(),
      previewUrl: null,
    });
    const mockProvider: EmailDeliveryProvider = { sendEmail };

    // Deliver first recipient -> files must STILL remain on disk for recipient #2
    await processEmailJob(
      {
        data: { scheduledEmailId: emailIds[0] },
        attemptsMade: 0,
        opts: { attempts: 3 },
        moveToDelayed: vi.fn(),
      },
      mockProvider,
      { rateLimiter: null },
    );

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0]?.[0]?.attachments).toHaveLength(2);
    for (const att of storedAttachments) {
      await expect(fs.access(att.storagePath)).resolves.toBeUndefined();
    }

    // Deliver second recipient -> files must now be cleaned up from disk
    await processEmailJob(
      {
        data: { scheduledEmailId: emailIds[1] },
        attemptsMade: 0,
        opts: { attempts: 3 },
        moveToDelayed: vi.fn(),
      },
      mockProvider,
      { rateLimiter: null },
    );

    expect(sendEmail).toHaveBeenCalledTimes(2);
    for (const att of storedAttachments) {
      await expect(fs.access(att.storagePath)).rejects.toThrow();
    }
  });

  it('should reject invalid file types (e.g. .exe) with 400', async () => {
    const res = await agent
      .post('/api/emails/schedule')
      .field('recipients', JSON.stringify([{ email: `bad-${testRunId}@example.com` }]))
      .field('subject', 'Invalid attachment')
      .field('bodyHtml', '<p>Should fail</p>')
      .field('scheduledAt', new Date(Date.now() + 60_000).toISOString())
      .attach('attachments', Buffer.from('MZ'), {
        filename: 'payload.exe',
        contentType: 'application/x-msdownload',
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Unsupported attachment type/i);
  });

  it('should reject more than 5 attachments with 400', async () => {
    let reqBuilder = agent
      .post('/api/emails/schedule')
      .field('recipients', JSON.stringify([{ email: `max-${testRunId}@example.com` }]))
      .field('subject', 'Too many attachments')
      .field('bodyHtml', '<p>Should fail</p>')
      .field('scheduledAt', new Date(Date.now() + 60_000).toISOString());

    for (let i = 0; i < 6; i++) {
      reqBuilder = reqBuilder.attach('attachments', Buffer.from(`file-${i}`), {
        filename: `file-${i}.txt`,
        contentType: 'text/plain',
      });
    }

    const res = await reqBuilder;
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Too many attachments/i);
  });

  it('should clean up attachment files when all scheduled emails in campaign are cancelled', async () => {
    const scheduleRes = await agent
      .post('/api/emails/schedule')
      .field('recipients', JSON.stringify([{ email: `cancel-${testRunId}@example.com` }]))
      .field('subject', `Cancel Attachment ${testRunId}`)
      .field('bodyHtml', '<p>Cancel me</p>')
      .field('scheduledAt', new Date(Date.now() + 120_000).toISOString())
      .attach('attachments', Buffer.from('cancel-data'), {
        filename: 'cancel.txt',
        contentType: 'text/plain',
      });

    expect(scheduleRes.status).toBe(201);
    const emailId = scheduleRes.body.data.scheduledEmails[0].id as string;
    const stored = await prisma.emailAttachment.findFirstOrThrow({
      where: { campaignId: scheduleRes.body.data.campaign.id },
    });

    await expect(fs.access(stored.storagePath)).resolves.toBeUndefined();

    const cancelRes = await agent.delete(`/api/emails/${emailId}`);
    expect(cancelRes.status).toBe(200);

    await expect(fs.access(stored.storagePath)).rejects.toThrow();
  });
});
