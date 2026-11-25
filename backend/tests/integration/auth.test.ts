import { URL } from 'url';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { config } from '../../src/config/env';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import * as authService from '../../src/services/authService';

const testRunId = `auth-int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

describe('Google OAuth & Session API - Integration Tests', () => {
  const originalGoogleConfig = { ...config.google };

  beforeAll(async () => {
    await connectDatabase();
  });

  afterEach(() => {
    Object.assign(config.google, originalGoogleConfig);
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await disconnectDatabase();
  });

  describe('GET /api/auth/me', () => {
    it('should return 401 when no session cookie is provided', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe('GET /api/auth/google', () => {
    it('should return 503 for JSON requests when Google OAuth is not configured', async () => {
      (config.google as { clientId: string }).clientId = '';
      (config.google as { clientSecret: string }).clientSecret = '';

      const res = await request(app)
        .get('/api/auth/google')
        .set('Accept', 'application/json');

      expect(res.status).toBe(503);
      expect(res.body.success).toBe(false);
    });

    it('should redirect to /login?error=oauth_not_configured for browser requests when unconfigured', async () => {
      (config.google as { clientId: string }).clientId = '';
      (config.google as { clientSecret: string }).clientSecret = '';

      const res = await request(app).get('/api/auth/google').set('Accept', 'text/html');

      expect(res.status).toBe(302);
      expect(res.headers['location']).toContain('/login?error=oauth_not_configured');
    });

    it('should redirect to Google OAuth consent URL with state and set HTTP-only cookie when configured', async () => {
      (config.google as { clientId: string }).clientId =
        '123456.apps.googleusercontent.com';
      (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
      (config.google as { callbackUrl: string }).callbackUrl =
        'http://localhost:5000/api/auth/google/callback';

      const res = await request(app).get('/api/auth/google');

      expect(res.status).toBe(302);
      expect(res.headers['location']).toContain(
        'https://accounts.google.com/o/oauth2/v2/auth',
      );
      expect(res.headers['location']).toContain('state=');

      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const cookieStr = Array.isArray(cookies) ? cookies.join(';') : String(cookies);
      expect(cookieStr).toContain('reachinbox.sid=');
      expect(cookieStr).toContain('HttpOnly');
    });
  });

  describe('GET /api/auth/google/callback & Session Lifecycle', () => {
    it('should redirect to /login with error when Google returns an OAuth error', async () => {
      const res = await request(app).get('/api/auth/google/callback?error=access_denied');
      expect(res.status).toBe(302);
      expect(res.headers['location']).toContain('/login?error=access_denied');
    });

    it('should reject callback with invalid or missing OAuth state (CSRF protection)', async () => {
      (config.google as { clientId: string }).clientId =
        '123456.apps.googleusercontent.com';
      (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';

      const res = await request(app).get(
        '/api/auth/google/callback?code=fake-code&state=wrong-state',
      );
      expect(res.status).toBe(302);
      expect(res.headers['location']).toContain('/login?error=invalid_state');
    });

    it('should authenticate user, create PostgreSQL record, serve /api/auth/me, and clear session on logout', async () => {
      (config.google as { clientId: string }).clientId =
        '123456.apps.googleusercontent.com';
      (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
      (config.google as { callbackUrl: string }).callbackUrl =
        'http://localhost:5000/api/auth/google/callback';

      const agent = request.agent(app);

      // Step 1: Initiate OAuth to get real state + session cookie
      const initRes = await agent.get('/api/auth/google');
      expect(initRes.status).toBe(302);
      const locationUrl = new URL(initRes.headers['location'] as string);
      const state = locationUrl.searchParams.get('state');
      expect(state).toBeTruthy();

      // Step 2: Mock external Google token verification boundary
      const email = `oauth-e2e-${testRunId}@example.com`;
      vi.spyOn(authService, 'verifyGoogleCallbackCode').mockResolvedValueOnce({
        googleId: `gid-e2e-${testRunId}`,
        email,
        name: 'Google E2E User',
        avatarUrl: 'https://lh3.googleusercontent.com/a/e2e-avatar',
      });

      // Step 3: Hit callback with valid code + state
      const cbRes = await agent.get(
        `/api/auth/google/callback?code=valid-auth-code&state=${state}`,
      );
      expect(cbRes.status).toBe(302);
      expect(cbRes.headers['location']).toBe(`${config.frontendUrl}/dashboard`);

      // Step 4: Verify authenticated /api/auth/me returns PostgreSQL user
      const meRes = await agent.get('/api/auth/me');
      expect(meRes.status).toBe(200);
      expect(meRes.body.success).toBe(true);
      expect(meRes.body.data.user.email).toBe(email);
      expect(meRes.body.data.user.name).toBe('Google E2E User');
      expect(meRes.body.data.user.avatarUrl).toBe(
        'https://lh3.googleusercontent.com/a/e2e-avatar',
      );

      // Step 5: Logout destroys session
      const logoutRes = await agent.post('/api/auth/logout');
      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.success).toBe(true);

      // Step 6: Subsequent /api/auth/me returns 401
      const meAfterLogout = await agent.get('/api/auth/me');
      expect(meAfterLogout.status).toBe(401);
    });
  });
});
