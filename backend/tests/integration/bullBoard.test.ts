import { URL } from 'url';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { config } from '../../src/config/env';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import * as authService from '../../src/services/authService';

const testRunId = `bb-int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function loginUser(email: string, suffix: string) {
  (config.google as { clientId: string }).clientId = '123456.apps.googleusercontent.com';
  (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
  (config.google as { callbackUrl: string }).callbackUrl =
    'http://localhost:5000/api/auth/google/callback';

  const agent = request.agent(app);
  const initRes = await agent.get('/api/auth/google');
  const state = new URL(initRes.headers['location'] as string).searchParams.get('state');

  vi.spyOn(authService, 'verifyGoogleCallbackCode').mockResolvedValueOnce({
    googleId: `gid-bb-${suffix}-${testRunId}`,
    email,
    name: `User ${suffix}`,
    avatarUrl: null,
  });

  await agent.get(`/api/auth/google/callback?code=code-${suffix}&state=${state}`);
  return agent;
}

describe('Bull Board Admin Dashboard Access Control - Integration Tests', () => {
  const originalGoogle = { ...config.google };
  const originalAdminEmails = [...config.admin.emails];
  const adminEmail = `admin-${testRunId}@example.com`;
  const regularEmail = `user-${testRunId}@example.com`;

  let adminAgent: ReturnType<typeof request.agent>;
  let regularAgent: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    await connectDatabase();
    adminAgent = await loginUser(adminEmail, 'admin');
    regularAgent = await loginUser(regularEmail, 'regular');
  });

  afterEach(() => {
    Object.assign(config.google, originalGoogle);
    (config.admin as { emails: string[] }).emails = [...originalAdminEmails];
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await disconnectDatabase();
  });

  it('should return 401 when accessing Bull Board without authentication', async () => {
    const res = await request(app).get('/api/admin/queues');
    expect(res.status).toBe(401);
  });

  it('should return 403 when a non-admin authenticated user accesses Bull Board', async () => {
    (config.admin as { emails: string[] }).emails = [adminEmail];
    const res = await regularAgent.get('/api/admin/queues');
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('should allow an authenticated admin user to access Bull Board UI', async () => {
    (config.admin as { emails: string[] }).emails = [adminEmail];
    const res = await adminAgent.get('/api/admin/queues/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });
});
