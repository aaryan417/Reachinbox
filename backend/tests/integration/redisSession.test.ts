import { describe, it, expect, afterAll } from 'vitest';
import { createClient, type RedisClientType } from 'redis';
import RedisStore from 'connect-redis';
import type { SessionData } from 'express-session';
import { config } from '../../src/config/env';

describe('Redis Session Store Persistence - Integration Tests', () => {
  const sessionId = `test-sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const prefix = 'reachinbox:test:sess:';
  const clients: RedisClientType[] = [];

  afterAll(async () => {
    for (const client of clients) {
      if (client.isOpen) {
        await client.del(`${prefix}${sessionId}`);
        await client.quit();
      }
    }
  });

  it('should persist session data in Redis across client disconnect/restart and remove it on destroy', async () => {
    const client1 = createClient({
      socket: {
        host: config.redis.host,
        port: config.redis.port,
      },
      password: config.redis.password || undefined,
    }) as RedisClientType;
    await client1.connect();
    clients.push(client1);

    const store1 = new RedisStore({ client: client1, prefix, ttl: 60 });
    const sessionPayload = {
      cookie: {
        originalMaxAge: 60000,
        expires: new Date(Date.now() + 60000),
        httpOnly: true,
        path: '/',
      },
      userId: 'user-redis-persist-123',
    } as SessionData;

    await new Promise<void>((resolve, reject) => {
      store1.set(sessionId, sessionPayload, (err) => (err ? reject(err) : resolve()));
    });

    // Simulate backend restart by closing client1 and opening a fresh client2
    await client1.quit();

    const client2 = createClient({
      socket: {
        host: config.redis.host,
        port: config.redis.port,
      },
      password: config.redis.password || undefined,
    }) as RedisClientType;
    await client2.connect();
    clients.push(client2);

    const store2 = new RedisStore({ client: client2, prefix, ttl: 60 });
    const loaded = await new Promise<SessionData | null>((resolve, reject) => {
      store2.get(sessionId, (err, data) => (err ? reject(err) : resolve(data ?? null)));
    });

    expect(loaded).not.toBeNull();
    expect(loaded?.userId).toBe('user-redis-persist-123');

    // Destroy session and verify removal
    await new Promise<void>((resolve, reject) => {
      store2.destroy(sessionId, (err) => (err ? reject(err) : resolve()));
    });

    const afterDestroy = await new Promise<SessionData | null>((resolve, reject) => {
      store2.get(sessionId, (err, data) => (err ? reject(err) : resolve(data ?? null)));
    });
    expect(afterDestroy).toBeNull();
  });
});
