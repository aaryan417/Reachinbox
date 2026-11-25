import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { config } from '../../src/config/env';
import { connectDatabase, disconnectDatabase, prisma } from '../../src/config/database';
import {
  findOrCreateGoogleUser,
  getUserById,
  isGoogleOAuthConfigured,
} from '../../src/services/authService';

const testRunId = `auth-svc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

describe('AuthService - Unit & DB Tests', () => {
  const originalGoogleConfig = { ...config.google };

  beforeAll(async () => {
    await connectDatabase();
  });

  afterEach(() => {
    Object.assign(config.google, originalGoogleConfig);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { contains: testRunId } },
    });
    await disconnectDatabase();
  });

  it('should return false for isGoogleOAuthConfigured when credentials are missing or placeholders', () => {
    (config.google as { clientId: string }).clientId = 'your_google_client_id_here';
    (config.google as { clientSecret: string }).clientSecret =
      'your_google_client_secret_here';
    expect(isGoogleOAuthConfigured()).toBe(false);

    (config.google as { clientId: string }).clientId = '';
    expect(isGoogleOAuthConfigured()).toBe(false);
  });

  it('should return true for isGoogleOAuthConfigured when real-shaped credentials are set', () => {
    (config.google as { clientId: string }).clientId =
      '123456.apps.googleusercontent.com';
    (config.google as { clientSecret: string }).clientSecret = 'GOCSPX-test-secret';
    (config.google as { callbackUrl: string }).callbackUrl =
      'http://localhost:5000/api/auth/google/callback';
    expect(isGoogleOAuthConfigured()).toBe(true);
  });

  it('should create a new user in PostgreSQL and update existing user on subsequent Google logins', async () => {
    const email = `oauth-user-${testRunId}@example.com`;
    const googleId = `gid-${testRunId}`;

    const created = await findOrCreateGoogleUser({
      googleId,
      email,
      name: 'Initial Name',
      avatarUrl: 'https://lh3.googleusercontent.com/a/initial',
    });

    expect(created.email).toBe(email);
    expect(created.name).toBe('Initial Name');

    const updated = await findOrCreateGoogleUser({
      googleId,
      email,
      name: 'Updated Name',
      avatarUrl: 'https://lh3.googleusercontent.com/a/updated',
    });

    expect(updated.id).toBe(created.id);
    expect(updated.name).toBe('Updated Name');
    expect(updated.avatarUrl).toBe('https://lh3.googleusercontent.com/a/updated');

    const fetched = await getUserById(created.id);
    expect(fetched?.email).toBe(email);
  });

  it('should return null from getUserById for non-existent user', async () => {
    const user = await getUserById('00000000-0000-0000-0000-000000000000');
    expect(user).toBeNull();
  });
});
