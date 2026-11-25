import { URL } from 'url';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import Redis from 'ioredis';
import app from '../../src/app';
import { config } from '../../src/config/env';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import * as authService from '../../src/services/authService';
import {
  decryptToken,
  encryptToken,
  notifyRateLimitReached,
} from '../../src/services/slackService';

const testRunId = `slack-int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function loginTestUser(suffix: string) {
  (config.google as { clientId: string }).clientId = '123456.apps.googleusercontent.com';
  (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
  (config.google as { callbackUrl: string }).callbackUrl =
    'http://localhost:5000/api/auth/google/callback';

  const agent = request.agent(app);
  const initRes = await agent.get('/api/auth/google');
  const state = new URL(initRes.headers['location'] as string).searchParams.get('state');
  const email = `slack-${suffix}-${testRunId}@example.com`;

  vi.spyOn(authService, 'verifyGoogleCallbackCode').mockResolvedValueOnce({
    googleId: `gid-slack-${suffix}-${testRunId}`,
    email,
    name: `Slack User ${suffix}`,
    avatarUrl: null,
  });

  await agent.get(`/api/auth/google/callback?code=code-${suffix}&state=${state}`);
  const me = await agent.get('/api/auth/me');
  return { agent, userId: me.body.data.user.id as string, email };
}

describe('Slack OAuth & Rate-Limit Notifications - Integration Tests', () => {
  const originalSlack = { ...config.slack };
  const originalGoogle = { ...config.google };
  let redis: Redis;
  let user: { agent: ReturnType<typeof request.agent>; userId: string; email: string };

  beforeAll(async () => {
    await connectDatabase();
    redis = new Redis({
      host: config.redis.host,
      port: config.redis.port,
      password: config.redis.password || undefined,
    });
    user = await loginTestUser('main');
  });

  afterEach(async () => {
    Object.assign(config.slack, originalSlack);
    Object.assign(config.google, originalGoogle);
    vi.restoreAllMocks();
    const keys = await redis.keys(`reachinbox:slack:rl_dedup:${user.userId}:*`);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  afterAll(async () => {
    await redis.quit();
    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await disconnectDatabase();
  });

  it('should encrypt and decrypt Slack tokens securely with AES-256-GCM', () => {
    const raw = 'xoxb-secret-slack-token-12345';
    const encrypted = encryptToken(raw);
    expect(encrypted).not.toContain(raw);
    expect(decryptToken(encrypted)).toBe(raw);
  });

  it('should require authentication on Slack endpoints', async () => {
    const res1 = await request(app).get('/api/slack/status');
    const res2 = await request(app).get('/api/slack/connect');
    const res3 = await request(app).post('/api/slack/disconnect');
    expect(res1.status).toBe(401);
    expect(res2.status).toBe(401);
    expect(res3.status).toBe(401);
  });

  it('should handle Slack OAuth connect, CSRF state check, encrypted token storage, status, disconnect, and reconnect', async () => {
    (config.slack as { clientId: string }).clientId = 'slack-client-id-123';
    (config.slack as { clientSecret: string }).clientSecret = 'slack-secret-456';
    (config.slack as { redirectUri: string }).redirectUri =
      'http://localhost:5000/api/slack/callback';

    // Connect redirects to Slack with state
    const connectRes = await user.agent.get('/api/slack/connect');
    expect(connectRes.status).toBe(302);
    const location = connectRes.headers['location'] as string;
    expect(location).toContain('https://slack.com/oauth/v2/authorize');
    const state = new URL(location).searchParams.get('state');
    expect(state).toBeTruthy();

    // Invalid state rejected (CSRF protection) and consumes one-time state
    const badCb = await user.agent.get('/api/slack/callback?code=abc&state=wrong');
    expect(badCb.status).toBe(302);
    expect(badCb.headers['location']).toContain('slackError=invalid_state');

    // Re-initiate connect for valid callback flow
    const connectRes2 = await user.agent.get('/api/slack/connect');
    const state2 = new URL(connectRes2.headers['location'] as string).searchParams.get(
      'state',
    );
    expect(state2).toBeTruthy();

    // Mock Slack token exchange HTTP call
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        access_token: 'xoxb-live-test-token',
        team: { id: `T-${testRunId}`, name: 'ReachInbox Workspace' },
        incoming_webhook: { channel_id: 'C999', channel: '#alerts' },
      }),
    } as Response);

    const goodCb = await user.agent.get(
      `/api/slack/callback?code=valid-slack-code&state=${state2}`,
    );
    expect(goodCb.status).toBe(302);
    expect(goodCb.headers['location']).toContain('slack=connected');

    // DB stores encrypted token (not plaintext)
    const dbRecord = await prisma.slackIntegration.findUnique({
      where: { userId: user.userId },
    });
    expect(dbRecord?.accessToken).toBeDefined();
    expect(dbRecord?.accessToken).not.toBe('xoxb-live-test-token');

    // Status API never exposes accessToken
    const statusRes = await user.agent.get('/api/slack/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.connected).toBe(true);
    expect(statusRes.body.data.teamName).toBe('ReachInbox Workspace');
    expect(JSON.stringify(statusRes.body)).not.toContain('xoxb-live-test-token');
    expect(statusRes.body.data.accessToken).toBeUndefined();

    // Reconnect clears old integration and returns fresh authUrl
    const reconnectRes = await user.agent.post('/api/slack/reconnect');
    expect(reconnectRes.status).toBe(200);
    expect(reconnectRes.body.data.authUrl).toContain(
      'https://slack.com/oauth/v2/authorize',
    );

    // Disconnect ensures clean removal
    const discRes = await user.agent.post('/api/slack/disconnect');
    expect(discRes.status).toBe(200);
    const afterDisc = await user.agent.get('/api/slack/status');
    expect(afterDisc.body.data.connected).toBe(false);
  });

  it('should send Slack rate-limit notification once and deduplicate repeated alerts in the same window', async () => {
    await prisma.slackIntegration.upsert({
      where: { userId: user.userId },
      update: {
        accessToken: encryptToken('xoxb-alert-token'),
        channelId: 'C123',
        isActive: true,
      },
      create: {
        userId: user.userId,
        teamId: `T-alert-${testRunId}`,
        channelId: 'C123',
        accessToken: encryptToken('xoxb-alert-token'),
        isActive: true,
      },
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    } as Response);

    const first = await notifyRateLimitReached(
      {
        userId: user.userId,
        reason: 'SENDER_HOURLY_LIMIT',
        senderKey: 'sender-1',
        deferUntil: new Date(Date.now() + 60_000),
      },
      redis,
    );
    expect(first).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Repeated rate-limit event in the same window is deduplicated
    const second = await notifyRateLimitReached(
      {
        userId: user.userId,
        reason: 'SENDER_HOURLY_LIMIT',
        senderKey: 'sender-1',
        deferUntil: new Date(Date.now() + 60_000),
      },
      redis,
    );
    expect(second).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
