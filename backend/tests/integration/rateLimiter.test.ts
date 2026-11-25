import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import Redis from 'ioredis';
import { config } from '../../src/config/env';
import { RedisRateLimiter } from '../../src/services/rateLimiterService';

const testPrefix = `reachinbox:test:rl:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

describe('RedisRateLimiter - Distributed Integration Tests', () => {
  let redis: Redis;
  let limiter: RedisRateLimiter;

  beforeAll(() => {
    redis = new Redis({
      host: config.redis.host,
      port: config.redis.port,
      password: config.redis.password || undefined,
    });
    limiter = new RedisRateLimiter({
      keyPrefix: testPrefix,
      windowMs: 60_000,
      redisClient: redis,
    });
  });

  afterEach(async () => {
    const keys = await redis.keys(`${testPrefix}*`);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  afterAll(async () => {
    await limiter.close();
    await redis.quit();
  });

  it('should enforce minimum delay between consecutive sends for a sender', async () => {
    const now = 1_700_000_000_000;
    const first = await limiter.acquireSendSlot({
      senderKey: 'sender-delay',
      senderHourlyLimit: 50,
      globalHourlyLimit: 200,
      minDelayMs: 500,
      nowMs: now,
    });
    expect(first.allowed).toBe(true);
    expect(first.reason).toBe('ALLOWED');

    const tooSoon = await limiter.acquireSendSlot({
      senderKey: 'sender-delay',
      senderHourlyLimit: 50,
      globalHourlyLimit: 200,
      minDelayMs: 500,
      nowMs: now + 200,
    });
    expect(tooSoon.allowed).toBe(false);
    expect(tooSoon.reason).toBe('MIN_DELAY');
    expect(tooSoon.retryAfterMs).toBe(300);

    const afterDelay = await limiter.acquireSendSlot({
      senderKey: 'sender-delay',
      senderHourlyLimit: 50,
      globalHourlyLimit: 200,
      minDelayMs: 500,
      nowMs: now + 500,
    });
    expect(afterDelay.allowed).toBe(true);
  });

  it('should enforce per-sender hourly limit while allowing other senders', async () => {
    const now = 1_700_000_000_000;
    for (let i = 0; i < 2; i += 1) {
      const res = await limiter.acquireSendSlot({
        senderKey: 'sender-a',
        senderHourlyLimit: 2,
        globalHourlyLimit: 100,
        minDelayMs: 0,
        nowMs: now,
      });
      expect(res.allowed).toBe(true);
    }

    const blocked = await limiter.acquireSendSlot({
      senderKey: 'sender-a',
      senderHourlyLimit: 2,
      globalHourlyLimit: 100,
      minDelayMs: 0,
      nowMs: now,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('SENDER_HOURLY_LIMIT');
    expect(blocked.retryAfterMs).toBeGreaterThan(0);

    const otherSender = await limiter.acquireSendSlot({
      senderKey: 'sender-b',
      senderHourlyLimit: 2,
      globalHourlyLimit: 100,
      minDelayMs: 0,
      nowMs: now,
    });
    expect(otherSender.allowed).toBe(true);
  });

  it('should enforce global hourly limit across all senders', async () => {
    const now = 1_700_000_000_000;
    const s1 = await limiter.acquireSendSlot({
      senderKey: 'g-sender-1',
      senderHourlyLimit: 50,
      globalHourlyLimit: 2,
      minDelayMs: 0,
      nowMs: now,
    });
    const s2 = await limiter.acquireSendSlot({
      senderKey: 'g-sender-2',
      senderHourlyLimit: 50,
      globalHourlyLimit: 2,
      minDelayMs: 0,
      nowMs: now,
    });
    expect(s1.allowed).toBe(true);
    expect(s2.allowed).toBe(true);

    const s3 = await limiter.acquireSendSlot({
      senderKey: 'g-sender-3',
      senderHourlyLimit: 50,
      globalHourlyLimit: 2,
      minDelayMs: 0,
      nowMs: now,
    });
    expect(s3.allowed).toBe(false);
    expect(s3.reason).toBe('GLOBAL_HOURLY_LIMIT');
  });

  it('should remain atomic under concurrent acquisitions (zero race over-sends)', async () => {
    const now = 1_700_000_000_000;
    const attempts = Array.from({ length: 10 }, () =>
      limiter.acquireSendSlot({
        senderKey: 'concurrent-sender',
        senderHourlyLimit: 3,
        globalHourlyLimit: 100,
        minDelayMs: 0,
        nowMs: now,
      }),
    );

    const results = await Promise.all(attempts);
    const allowedCount = results.filter((r) => r.allowed).length;
    const rejectedCount = results.filter((r) => !r.allowed).length;
    expect(allowedCount).toBe(3);
    expect(rejectedCount).toBe(7);
  });

  it('should reset limits on window rollover', async () => {
    const shortLimiter = new RedisRateLimiter({
      keyPrefix: `${testPrefix}:rollover`,
      windowMs: 100,
      redisClient: redis,
    });

    const t0 = 1_700_000_000_000;
    const first = await shortLimiter.acquireSendSlot({
      senderKey: 'roll-sender',
      senderHourlyLimit: 1,
      globalHourlyLimit: 10,
      minDelayMs: 0,
      nowMs: t0,
    });
    expect(first.allowed).toBe(true);

    const blocked = await shortLimiter.acquireSendSlot({
      senderKey: 'roll-sender',
      senderHourlyLimit: 1,
      globalHourlyLimit: 10,
      minDelayMs: 0,
      nowMs: t0 + 20,
    });
    expect(blocked.allowed).toBe(false);

    const nextWindow = await shortLimiter.acquireSendSlot({
      senderKey: 'roll-sender',
      senderHourlyLimit: 1,
      globalHourlyLimit: 10,
      minDelayMs: 0,
      nowMs: t0 + 120,
    });
    expect(nextWindow.allowed).toBe(true);
  });

  it('should enforce campaignHourlyLimit independently from senderHourlyLimit and set Redis TTLs', async () => {
    const now = 1_700_000_000_000;
    const first = await limiter.acquireSendSlot({
      senderKey: 'camp-sender',
      campaignKey: 'campaign-1',
      senderHourlyLimit: 50,
      campaignHourlyLimit: 1,
      globalHourlyLimit: 200,
      minDelayMs: 500,
      nowMs: now,
    });
    expect(first.allowed).toBe(true);

    const blockedByCampaign = await limiter.acquireSendSlot({
      senderKey: 'camp-sender',
      campaignKey: 'campaign-1',
      senderHourlyLimit: 50,
      campaignHourlyLimit: 1,
      globalHourlyLimit: 200,
      minDelayMs: 0,
      nowMs: now + 1000,
    });
    expect(blockedByCampaign.allowed).toBe(false);
    expect(blockedByCampaign.reason).toBe('CAMPAIGN_HOURLY_LIMIT');

    const keys = await redis.keys(`${testPrefix}:*`);
    expect(keys.length).toBeGreaterThanOrEqual(4);
    for (const key of keys) {
      const ttl = await redis.pttl(key);
      expect(ttl).toBeGreaterThan(0);
    }
  });

  it('should allow at most 1 slot on simultaneous minDelayMs acquisitions', async () => {
    const now = 1_700_000_000_000;
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        limiter.acquireSendSlot({
          senderKey: 'sim-delay-sender',
          senderHourlyLimit: 50,
          globalHourlyLimit: 200,
          minDelayMs: 500,
          nowMs: now,
        }),
      ),
    );

    const allowed = results.filter((r) => r.allowed);
    const deferred = results.filter((r) => !r.allowed);
    expect(allowed).toHaveLength(1);
    expect(deferred).toHaveLength(4);
    expect(
      deferred.every((d) => d.reason === 'MIN_DELAY' && d.retryAfterMs === 500),
    ).toBe(true);
  });

  it('should anchor a full 1-hour window from the first send even near a UTC hour boundary (not 10 minutes)', async () => {
    const hourLimiter = new RedisRateLimiter({
      keyPrefix: `${testPrefix}:hourly`,
      windowMs: 60 * 60 * 1000,
      redisClient: redis,
    });

    // 50 minutes past a UTC hour (e.g. 08:50:00 UTC)
    const tenMinutesBeforeUtcHour = Date.UTC(2026, 10, 25, 8, 50, 0, 0);

    const first = await hourLimiter.acquireSendSlot({
      senderKey: 'boundary-sender',
      campaignKey: 'boundary-campaign',
      senderHourlyLimit: 50,
      campaignHourlyLimit: 1,
      globalHourlyLimit: 200,
      minDelayMs: 0,
      nowMs: tenMinutesBeforeUtcHour,
    });
    expect(first.allowed).toBe(true);

    // 1 minute later (08:51:00 UTC): remaining wait must be ~59 minutes, NOT ~9 minutes
    const second = await hourLimiter.acquireSendSlot({
      senderKey: 'boundary-sender',
      campaignKey: 'boundary-campaign',
      senderHourlyLimit: 50,
      campaignHourlyLimit: 1,
      globalHourlyLimit: 200,
      minDelayMs: 0,
      nowMs: tenMinutesBeforeUtcHour + 60_000,
    });
    expect(second.allowed).toBe(false);
    expect(second.reason).toBe('CAMPAIGN_HOURLY_LIMIT');
    expect(second.retryAfterMs).toBe(59 * 60 * 1000);

    // At 09:00:00 UTC (10 minutes later), limit must STILL be active
    const atUtcBoundary = await hourLimiter.acquireSendSlot({
      senderKey: 'boundary-sender',
      campaignKey: 'boundary-campaign',
      senderHourlyLimit: 50,
      campaignHourlyLimit: 1,
      globalHourlyLimit: 200,
      minDelayMs: 0,
      nowMs: tenMinutesBeforeUtcHour + 10 * 60_000,
    });
    expect(atUtcBoundary.allowed).toBe(false);
    expect(atUtcBoundary.retryAfterMs).toBe(50 * 60 * 1000);

    // Exactly 1 hour after first send (09:50:00 UTC), next hourly window opens
    const afterFullHour = await hourLimiter.acquireSendSlot({
      senderKey: 'boundary-sender',
      campaignKey: 'boundary-campaign',
      senderHourlyLimit: 50,
      campaignHourlyLimit: 1,
      globalHourlyLimit: 200,
      minDelayMs: 0,
      nowMs: tenMinutesBeforeUtcHour + 60 * 60 * 1000,
    });
    expect(afterFullHour.allowed).toBe(true);
  });
});
