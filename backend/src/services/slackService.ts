import crypto from 'crypto';
import Redis from 'ioredis';
import { config } from '../config/env';
import { prisma } from '../config/database';
import { AppError } from '../utils/AppError';
import type { RateLimitReason } from './rateLimiterService';

const PLACEHOLDER_PREFIX = 'your_slack_';

export interface SlackOAuthTokenResult {
  accessToken: string;
  teamId: string;
  teamName: string | null;
  channelId: string | null;
  channelName: string | null;
}

export interface SlackConnectionStatus {
  connected: boolean;
  teamId: string | null;
  teamName: string | null;
  channelId: string | null;
  channelName: string | null;
  isActive: boolean;
  updatedAt: Date | null;
}

export interface RateLimitNotificationPayload {
  userId: string;
  reason: RateLimitReason;
  senderKey: string;
  campaignId?: string | null;
  deferUntil: Date;
}

function getEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(config.security.tokenEncryptionKey).digest();
}

export function encryptToken(plainText: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptToken(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new AppError('Invalid encrypted token format', 500);
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(ivHex!, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex!, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex!, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function isSlackConfigured(): boolean {
  const { clientId, clientSecret, redirectUri } = config.slack;
  return (
    Boolean(clientId) &&
    Boolean(clientSecret) &&
    Boolean(redirectUri) &&
    !clientId.startsWith(PLACEHOLDER_PREFIX) &&
    !clientSecret.startsWith(PLACEHOLDER_PREFIX)
  );
}

export function getSlackAuthUrl(state: string): string {
  if (!isSlackConfigured()) {
    throw new AppError('Slack OAuth is not configured', 503);
  }
  const params = new URLSearchParams({
    client_id: config.slack.clientId,
    scope: 'chat:write,incoming-webhook',
    redirect_uri: config.slack.redirectUri,
    state,
  });
  return `https://slack.com/oauth/v2/authorize?${params.toString()}`;
}

interface SlackOAuthApiResponse {
  ok: boolean;
  error?: string;
  access_token?: string;
  team?: { id?: string; name?: string };
  incoming_webhook?: { channel_id?: string; channel?: string };
}

export async function exchangeSlackCode(code: string): Promise<SlackOAuthTokenResult> {
  if (!isSlackConfigured()) {
    throw new AppError('Slack OAuth is not configured', 503);
  }

  const body = new URLSearchParams({
    client_id: config.slack.clientId,
    client_secret: config.slack.clientSecret,
    code,
    redirect_uri: config.slack.redirectUri,
  });

  const res = await fetch('https://slack.com/api/oauth.v2.access', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json()) as SlackOAuthApiResponse;
  if (!res.ok || !data.ok || !data.access_token || !data.team?.id) {
    throw new AppError(
      `Slack OAuth exchange failed: ${data.error ?? res.statusText}`,
      401,
    );
  }

  return {
    accessToken: data.access_token,
    teamId: data.team.id,
    teamName: data.team.name ?? null,
    channelId: data.incoming_webhook?.channel_id ?? null,
    channelName: data.incoming_webhook?.channel ?? null,
  };
}

export async function saveSlackIntegration(userId: string, oauth: SlackOAuthTokenResult) {
  const encryptedToken = encryptToken(oauth.accessToken);

  return prisma.slackIntegration.upsert({
    where: { userId },
    update: {
      teamId: oauth.teamId,
      teamName: oauth.teamName,
      channelId: oauth.channelId,
      channelName: oauth.channelName,
      accessToken: encryptedToken,
      isActive: true,
    },
    create: {
      userId,
      teamId: oauth.teamId,
      teamName: oauth.teamName,
      channelId: oauth.channelId,
      channelName: oauth.channelName,
      accessToken: encryptedToken,
      isActive: true,
    },
    select: {
      id: true,
      teamId: true,
      teamName: true,
      channelId: true,
      channelName: true,
      isActive: true,
      updatedAt: true,
    },
  });
}

export async function getSlackStatus(userId: string): Promise<SlackConnectionStatus> {
  const integration = await prisma.slackIntegration.findUnique({
    where: { userId },
    select: {
      teamId: true,
      teamName: true,
      channelId: true,
      channelName: true,
      isActive: true,
      updatedAt: true,
    },
  });

  if (!integration) {
    return {
      connected: false,
      teamId: null,
      teamName: null,
      channelId: null,
      channelName: null,
      isActive: false,
      updatedAt: null,
    };
  }

  return {
    connected: integration.isActive,
    teamId: integration.teamId,
    teamName: integration.teamName,
    channelId: integration.channelId,
    channelName: integration.channelName,
    isActive: integration.isActive,
    updatedAt: integration.updatedAt,
  };
}

export async function disconnectSlack(userId: string): Promise<void> {
  await prisma.slackIntegration.deleteMany({
    where: { userId },
  });
}

let slackDedupRedis: Redis | null = null;

function getSlackDedupRedis(): Redis {
  if (!slackDedupRedis) {
    slackDedupRedis = new Redis({
      host: config.redis.host,
      port: config.redis.port,
      password: config.redis.password || undefined,
    });
  }
  return slackDedupRedis;
}

export async function closeSlackDedupRedis(): Promise<void> {
  if (slackDedupRedis && slackDedupRedis.status !== 'end') {
    await slackDedupRedis.quit();
    slackDedupRedis = null;
  }
}

export async function notifyRateLimitReached(
  payload: RateLimitNotificationPayload,
  dedupRedis: Redis = getSlackDedupRedis(),
): Promise<boolean> {
  const integration = await prisma.slackIntegration.findUnique({
    where: { userId: payload.userId },
  });

  if (!integration || !integration.isActive) {
    return false;
  }

  // Deduplicate notifications per user + reason + scope within the current hour window
  const hourBucket = Math.floor(Date.now() / 3_600_000);
  const scope = payload.campaignId ?? payload.senderKey;
  const dedupKey = `reachinbox:slack:rl_dedup:${payload.userId}:${payload.reason}:${scope}:${hourBucket}`;
  const acquired = await dedupRedis.set(dedupKey, '1', 'EX', 3600, 'NX');
  if (acquired !== 'OK') {
    return false;
  }

  const token = decryptToken(integration.accessToken);
  const channel = integration.channelId ?? integration.channelName ?? 'general';
  const text = `[ReachInbox] Rate limit reached (${payload.reason}). Deferred until ${payload.deferUntil.toISOString()}.`;

  const res = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({ channel, text }),
  });

  const data = (await res.json()) as { ok: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new AppError(`Slack notification failed: ${data.error ?? res.statusText}`, 502);
  }

  return true;
}
