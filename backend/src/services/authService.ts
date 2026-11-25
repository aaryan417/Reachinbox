import { OAuth2Client } from 'google-auth-library';
import { config } from '../config/env';
import { prisma } from '../config/database';
import { AppError } from '../utils/AppError';
import type { AuthenticatedUser } from '../types/session';

export interface GoogleUserProfile {
  googleId: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

const PLACEHOLDER_PREFIX = 'your_google_';

export function isGoogleOAuthConfigured(): boolean {
  const { clientId, clientSecret, callbackUrl } = config.google;
  return (
    Boolean(clientId) &&
    Boolean(clientSecret) &&
    Boolean(callbackUrl) &&
    !clientId.startsWith(PLACEHOLDER_PREFIX) &&
    !clientSecret.startsWith(PLACEHOLDER_PREFIX)
  );
}

export function createOAuthClient(): OAuth2Client {
  if (!isGoogleOAuthConfigured()) {
    throw new AppError('Google OAuth is not configured', 503);
  }
  return new OAuth2Client(
    config.google.clientId,
    config.google.clientSecret,
    config.google.callbackUrl,
  );
}

export function getGoogleAuthUrl(state: string): string {
  const client = createOAuthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'email', 'profile'],
    state,
    prompt: 'select_account',
  });
}

export async function verifyGoogleCallbackCode(
  code: string,
  oauthClient?: OAuth2Client,
): Promise<GoogleUserProfile> {
  const client = oauthClient ?? createOAuthClient();
  const { tokens } = await client.getToken(code);

  if (!tokens.id_token) {
    throw new AppError('Google OAuth response did not include an ID token', 401);
  }

  const ticket = await client.verifyIdToken({
    idToken: tokens.id_token,
    audience: config.google.clientId,
  });

  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw new AppError('Invalid Google ID token payload', 401);
  }

  if (payload.email_verified === false) {
    throw new AppError('Google account email is not verified', 403);
  }

  return {
    googleId: payload.sub,
    email: payload.email.toLowerCase(),
    name: payload.name ?? null,
    avatarUrl: payload.picture ?? null,
  };
}

export async function findOrCreateGoogleUser(
  profile: GoogleUserProfile,
): Promise<AuthenticatedUser> {
  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ googleId: profile.googleId }, { email: profile.email }],
    },
    select: {
      id: true,
      email: true,
      name: true,
      avatarUrl: true,
      createdAt: true,
    },
  });

  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data: {
        googleId: profile.googleId,
        name: profile.name ?? existing.name,
        avatarUrl: profile.avatarUrl ?? existing.avatarUrl,
      },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        createdAt: true,
      },
    });
  }

  return prisma.user.create({
    data: {
      email: profile.email,
      googleId: profile.googleId,
      name: profile.name,
      avatarUrl: profile.avatarUrl,
    },
    select: {
      id: true,
      email: true,
      name: true,
      avatarUrl: true,
      createdAt: true,
    },
  });
}

export async function getUserById(userId: string): Promise<AuthenticatedUser | null> {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      avatarUrl: true,
      createdAt: true,
    },
  });
}
