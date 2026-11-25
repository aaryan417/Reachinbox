import { URL } from 'url';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import { Client } from '@elastic/elasticsearch';
import { EmailStatus } from '@prisma/client';
import Redis from 'ioredis';
import app from '../../src/app';
import { config } from '../../src/config/env';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import * as authService from '../../src/services/authService';
import {
  closeElasticsearchClients,
  EMAIL_INDEX_NAME,
  ensureEmailIndex,
  getElasticsearchClient,
  getPendingReindexIds,
  indexScheduledEmailSafe,
  reindexEmails,
  searchUserEmails,
} from '../../src/services/elasticsearchService';

const testRunId = `es-int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const testIndex = `reachinbox-test-emails-${testRunId}`;

async function loginTestUser(suffix: string) {
  (config.google as { clientId: string }).clientId = '123456.apps.googleusercontent.com';
  (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
  (config.google as { callbackUrl: string }).callbackUrl =
    'http://localhost:5000/api/auth/google/callback';

  const agent = request.agent(app);
  const initRes = await agent.get('/api/auth/google');
  const state = new URL(initRes.headers['location'] as string).searchParams.get('state');
  const email = `es-${suffix}-${testRunId}@example.com`;

  vi.spyOn(authService, 'verifyGoogleCallbackCode').mockResolvedValueOnce({
    googleId: `gid-es-${suffix}-${testRunId}`,
    email,
    name: `ES User ${suffix}`,
    avatarUrl: null,
  });

  await agent.get(`/api/auth/google/callback?code=code-${suffix}&state=${state}`);
  const me = await agent.get('/api/auth/me');
  return { agent, userId: me.body.data.user.id as string, email };
}

describe('Elasticsearch Email Search & Reindex Recovery - Integration Tests', () => {
  const originalGoogle = { ...config.google };
  let esClient: Client;
  let redis: Redis;
  let userA: { agent: ReturnType<typeof request.agent>; userId: string; email: string };
  let userB: { agent: ReturnType<typeof request.agent>; userId: string; email: string };

  beforeAll(async () => {
    await connectDatabase();
    esClient = getElasticsearchClient();
    redis = new Redis({
      host: config.redis.host,
      port: config.redis.port,
      password: config.redis.password || undefined,
    });
    await ensureEmailIndex(testIndex, esClient);
    userA = await loginTestUser('a');
    userB = await loginTestUser('b');
  });

  afterEach(() => {
    Object.assign(config.google, originalGoogle);
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await esClient.indices.delete({ index: testIndex }).catch(() => undefined);
    await esClient.indices.delete({ index: EMAIL_INDEX_NAME }).catch(() => undefined);
    await redis.del('reachinbox:es:reindex_pending');
    await redis.quit();
    await closeElasticsearchClients();
    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await disconnectDatabase();
  });

  it('should index emails into Elasticsearch, support filtered search, and enforce per-user isolation', async () => {
    const emailA = await prisma.scheduledEmail.create({
      data: {
        userId: userA.userId,
        recipientEmail: `target-alpha-${testRunId}@example.com`,
        recipientName: 'Alpha Customer',
        subject: `Quarterly Invoice ${testRunId}`,
        bodyHtml: '<p>Please find your invoice attached.</p>',
        bodyText: 'Please find your invoice attached.',
        status: EmailStatus.SENT,
        scheduledAt: new Date(),
        sentAt: new Date(),
        idempotencyKey: `es-a-${testRunId}`,
      },
    });

    const emailB = await prisma.scheduledEmail.create({
      data: {
        userId: userB.userId,
        recipientEmail: `target-beta-${testRunId}@example.com`,
        subject: `Quarterly Invoice ${testRunId}`,
        bodyHtml: '<p>User B confidential invoice</p>',
        status: EmailStatus.SENT,
        scheduledAt: new Date(),
        sentAt: new Date(),
        idempotencyKey: `es-b-${testRunId}`,
      },
    });

    expect(await indexScheduledEmailSafe(emailA.id, testIndex, esClient, redis)).toBe(
      true,
    );
    expect(await indexScheduledEmailSafe(emailB.id, testIndex, esClient, redis)).toBe(
      true,
    );

    const searchA = await searchUserEmails(
      userA.userId,
      { q: 'Quarterly Invoice', status: EmailStatus.SENT, page: 1, limit: 10 },
      testIndex,
      esClient,
    );

    expect(searchA.items).toHaveLength(1);
    expect(searchA.items[0]?.id).toBe(emailA.id);
    expect(searchA.items[0]?.recipientEmail).toBe(
      `target-alpha-${testRunId}@example.com`,
    );
  }, 15_000);

  it('should queue failed indexing attempts in Redis and recover via reindexEmails', async () => {
    const email = await prisma.scheduledEmail.create({
      data: {
        userId: userA.userId,
        recipientEmail: `recover-es-${testRunId}@example.com`,
        subject: `Recoverable Subject ${testRunId}`,
        bodyHtml: '<p>Recover ES indexing</p>',
        status: EmailStatus.QUEUED,
        scheduledAt: new Date(),
        idempotencyKey: `es-rec-${testRunId}`,
      },
    });

    const brokenClient = new Client({
      node: 'http://127.0.0.1:59999',
      maxRetries: 0,
      requestTimeout: 1000,
    });
    const indexedOk = await indexScheduledEmailSafe(
      email.id,
      testIndex,
      brokenClient,
      redis,
    );
    expect(indexedOk).toBe(false);
    await brokenClient.close();

    const pending = await getPendingReindexIds(redis);
    expect(pending).toContain(email.id);

    const recovery = await reindexEmails({
      onlyPending: true,
      indexName: testIndex,
      client: esClient,
      redis,
    });
    expect(recovery.indexed).toBeGreaterThanOrEqual(1);
    expect(recovery.failed).toBe(0);

    const pendingAfter = await getPendingReindexIds(redis);
    expect(pendingAfter).not.toContain(email.id);
  });

  it('should enforce authentication on GET /api/emails/search and POST /api/emails/reindex', async () => {
    const unauthSearch = await request(app).get('/api/emails/search?q=test');
    const unauthReindex = await request(app).post('/api/emails/reindex');
    expect(unauthSearch.status).toBe(401);
    expect(unauthReindex.status).toBe(401);

    const reindexRes = await userA.agent.post('/api/emails/reindex');
    expect(reindexRes.status).toBe(200);
    expect(reindexRes.body.success).toBe(true);

    const searchRes = await userA.agent.get(
      `/api/emails/search?q=${encodeURIComponent(testRunId)}`,
    );
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.success).toBe(true);
    expect(Array.isArray(searchRes.body.data)).toBe(true);
    expect(
      searchRes.body.data.every(
        (item: { userId: string }) => item.userId === userA.userId,
      ),
    ).toBe(true);
  });
});
