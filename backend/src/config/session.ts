import session from 'express-session';
import RedisStore from 'connect-redis';
import { createClient, type RedisClientType } from 'redis';
import { config } from './env';

let redisClient: RedisClientType | null = null;

function createSessionStore(): session.Store | undefined {
  if (config.isTest) {
    // Use default MemoryStore in isolated unit/integration tests
    return undefined;
  }

  const client = createClient({
    socket: {
      host: config.redis.host,
      port: config.redis.port,
    },
    password: config.redis.password || undefined,
  });

  client.on('error', (err: Error) => {
    console.error('[Session] Redis connection error:', err.message);
  });

  void client.connect().catch((err: Error) => {
    console.error('[Session] Redis initial connect failed:', err.message);
  });

  redisClient = client as RedisClientType;

  return new RedisStore({
    client,
    prefix: 'reachinbox:sess:',
    ttl: config.session.ttlSeconds,
  });
}

export const sessionMiddleware = session({
  name: config.session.cookieName,
  secret: config.session.secret,
  store: createSessionStore(),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: config.session.ttlSeconds * 1000,
  },
});

export async function closeSessionStore(): Promise<void> {
  if (redisClient && redisClient.isOpen) {
    await redisClient.quit();
    redisClient = null;
  }
}
