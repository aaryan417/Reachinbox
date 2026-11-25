import dotenv from 'dotenv';
import path from 'path';

const backendEnvPath = path.resolve(__dirname, '../../.env');
const rootEnvPath = path.resolve(__dirname, '../../../.env');

// Load backend/.env explicitly first (overriding any stale/empty inherited env vars outside tests)
// regardless of current working directory, then fill remaining unset vars from root .env.
dotenv.config({
  path: backendEnvPath,
  override: process.env['NODE_ENV'] !== 'test',
});
dotenv.config({ path: rootEnvPath });

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optionalEnv(key: string, defaultValue: string): string {
  return process.env[key] ?? defaultValue;
}

export const config = {
  nodeEnv: optionalEnv('NODE_ENV', 'development'),
  port: parseInt(optionalEnv('PORT', '5000'), 10),
  frontendUrl: optionalEnv('FRONTEND_URL', 'http://localhost:5173'),
  backendUrl: optionalEnv('BACKEND_URL', 'http://localhost:5000'),

  database: {
    url: process.env['DATABASE_URL'],
  },

  redis: {
    host: optionalEnv('REDIS_HOST', 'localhost'),
    port: parseInt(optionalEnv('REDIS_PORT', '6379'), 10),
    password: process.env['REDIS_PASSWORD'],
  },

  elasticsearch: {
    url: optionalEnv('ELASTICSEARCH_URL', 'http://localhost:9200'),
  },

  google: {
    clientId: (process.env['GOOGLE_CLIENT_ID'] ?? '').trim(),
    clientSecret: (process.env['GOOGLE_CLIENT_SECRET'] ?? '').trim(),
    callbackUrl: optionalEnv(
      'GOOGLE_CALLBACK_URL',
      'http://localhost:5000/api/auth/google/callback',
    ).trim(),
  },

  session: {
    secret:
      process.env['NODE_ENV'] === 'production'
        ? requireEnv('SESSION_SECRET')
        : optionalEnv('SESSION_SECRET', 'reachinbox-dev-session-secret-change-in-prod'),
    cookieName: 'reachinbox.sid',
    ttlSeconds: 60 * 60 * 24 * 7, // 7 days
  },

  worker: {
    concurrency: parseInt(optionalEnv('WORKER_CONCURRENCY', '5'), 10),
    minDelayBetweenEmailsMs: parseInt(
      optionalEnv('MIN_DELAY_BETWEEN_EMAILS_MS', '1000'),
      10,
    ),
    maxEmailsPerHourPerSender: parseInt(
      optionalEnv('MAX_EMAILS_PER_HOUR_PER_SENDER', '50'),
      10,
    ),
    maxEmailsPerHourGlobal: parseInt(
      optionalEnv('MAX_EMAILS_PER_HOUR_GLOBAL', '200'),
      10,
    ),
    maxAttempts: parseInt(optionalEnv('WORKER_MAX_ATTEMPTS', '3'), 10),
    backoffDelayMs: parseInt(optionalEnv('WORKER_BACKOFF_DELAY_MS', '2000'), 10),
  },

  ethereal: {
    host: optionalEnv('ETHEREAL_HOST', 'smtp.ethereal.email'),
    port: parseInt(optionalEnv('ETHEREAL_PORT', '587'), 10),
    user: process.env['ETHEREAL_USER'] ?? '',
    password: process.env['ETHEREAL_PASSWORD'] ?? '',
    fromName: optionalEnv('ETHEREAL_FROM_NAME', 'ReachInbox'),
  },

  slack: {
    clientId: process.env['SLACK_CLIENT_ID'] ?? '',
    clientSecret: process.env['SLACK_CLIENT_SECRET'] ?? '',
    redirectUri: optionalEnv(
      'SLACK_REDIRECT_URI',
      'http://localhost:5000/api/slack/callback',
    ),
  },

  security: {
    tokenEncryptionKey:
      process.env['TOKEN_ENCRYPTION_KEY'] ??
      process.env['SESSION_SECRET'] ??
      'reachinbox-dev-token-key-change-in-prod',
  },

  admin: {
    emails: (process.env['ADMIN_EMAILS'] ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  },

  isProduction: optionalEnv('NODE_ENV', 'development') === 'production',
  isDevelopment: optionalEnv('NODE_ENV', 'development') === 'development',
  isTest: optionalEnv('NODE_ENV', 'development') === 'test',
} as const;

export { requireEnv, optionalEnv };
