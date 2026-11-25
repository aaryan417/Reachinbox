import fs from 'fs/promises';
import path from 'path';
import { URL } from 'url';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import { EmailStatus } from '@prisma/client';
import app from '../../src/app';
import { config } from '../../src/config/env';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import { closeEmailQueue } from '../../src/queues/emailQueue';
import {
  ATTACHMENTS_DIR,
  ensureAttachmentsDir,
} from '../../src/services/attachmentService';
import * as authService from '../../src/services/authService';

const testRunId = `del-sent-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function loginTestUser(suffix: string) {
  (config.google as { clientId: string }).clientId = '123456.apps.googleusercontent.com';
  (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
  (config.google as { callbackUrl: string }).callbackUrl =
    'http://localhost:5000/api/auth/google/callback';

  const agent = request.agent(app);
  const initRes = await agent.get('/api/auth/google');
  const state = new URL(initRes.headers['location'] as string).searchParams.get('state');

  vi.spyOn(authService, 'verifyGoogleCallbackCode').mockResolvedValueOnce({
    googleId: `gid-del-${suffix}-${testRunId}`,
    email: `del-${suffix}-${testRunId}@example.com`,
    name: `Delete User ${suffix}`,
    avatarUrl: null,
  });

  await agent.get(`/api/auth/google/callback?code=code-${suffix}&state=${state}`);
  const me = await agent.get('/api/auth/me');
  return { agent, userId: me.body.data.user.id as string };
}

describe('DELETE /api/emails/sent/:id - Integration Tests', () => {
  const originalGoogle = { ...config.google };
  let userA: { agent: ReturnType<typeof request.agent>; userId: string };
  let userB: { agent: ReturnType<typeof request.agent>; userId: string };

  beforeAll(async () => {
    await connectDatabase();
    userA = await loginTestUser('a');
    userB = await loginTestUser('b');
  });

  afterEach(() => {
    Object.assign(config.google, originalGoogle);
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await closeEmailQueue();
    await disconnectDatabase();
  });

  it('should require authentication', async () => {
    const res = await request(app).delete(
      '/api/emails/sent/00000000-0000-4000-8000-000000000000',
    );
    expect(res.status).toBe(401);
  });

  it('should prevent deleting another user Sent email (tenant isolation)', async () => {
    const email = await prisma.scheduledEmail.create({
      data: {
        userId: userA.userId,
        recipientEmail: `other-${testRunId}@example.com`,
        subject: `User A Sent ${testRunId}`,
        bodyHtml: '<p>Private</p>',
        status: EmailStatus.SENT,
        scheduledAt: new Date(),
        sentAt: new Date(),
        idempotencyKey: `del-iso-${testRunId}`,
      },
    });

    const res = await userB.agent.delete(`/api/emails/sent/${email.id}`);
    expect(res.status).toBe(404);

    const stillExists = await prisma.scheduledEmail.findUnique({
      where: { id: email.id },
    });
    expect(stillExists).not.toBeNull();
  });

  it('should reject deleting an active QUEUED email with 409', async () => {
    const email = await prisma.scheduledEmail.create({
      data: {
        userId: userA.userId,
        recipientEmail: `queued-${testRunId}@example.com`,
        subject: `Queued ${testRunId}`,
        bodyHtml: '<p>Still queued</p>',
        status: EmailStatus.QUEUED,
        scheduledAt: new Date(Date.now() + 60_000),
        idempotencyKey: `del-q-${testRunId}`,
      },
    });

    const res = await userA.agent.delete(`/api/emails/sent/${email.id}`);
    expect(res.status).toBe(409);
  });

  it('should delete a Sent email, its attachment metadata, and clean up unreferenced files', async () => {
    await ensureAttachmentsDir();
    const storageKey = `del-att-${testRunId}.txt`;
    const storagePath = path.join(ATTACHMENTS_DIR, storageKey);
    await fs.writeFile(storagePath, 'sent attachment bytes');

    const campaign = await prisma.campaign.create({
      data: {
        userId: userA.userId,
        name: `Delete Campaign ${testRunId}`,
        subject: `Delete Sent ${testRunId}`,
        bodyHtml: '<p>Sent</p>',
        totalRecipients: 1,
        sentCount: 1,
      },
    });

    await prisma.emailAttachment.create({
      data: {
        campaignId: campaign.id,
        originalName: 'sent.txt',
        mimeType: 'text/plain',
        sizeBytes: 21,
        storageKey,
        storagePath,
      },
    });

    const sentEmail = await prisma.scheduledEmail.create({
      data: {
        userId: userA.userId,
        campaignId: campaign.id,
        recipientEmail: `done-${testRunId}@example.com`,
        subject: `Delete Sent ${testRunId}`,
        bodyHtml: '<p>Sent</p>',
        status: EmailStatus.SENT,
        scheduledAt: new Date(),
        sentAt: new Date(),
        idempotencyKey: `del-ok-${testRunId}`,
      },
    });

    const res = await userA.agent.delete(`/api/emails/sent/${sentEmail.id}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    expect(
      await prisma.scheduledEmail.findUnique({ where: { id: sentEmail.id } }),
    ).toBeNull();
    expect(
      await prisma.emailAttachment.count({ where: { campaignId: campaign.id } }),
    ).toBe(0);
    await expect(fs.access(storagePath)).rejects.toThrow();
  });
});
