import Redis from 'ioredis';
import { config } from '../config/env';

export type RateLimitReason =
  | 'ALLOWED'
  | 'SENDER_HOURLY_LIMIT'
  | 'CAMPAIGN_HOURLY_LIMIT'
  | 'GLOBAL_HOURLY_LIMIT'
  | 'MIN_DELAY';

export interface RateLimitCheckRequest {
  senderKey: string;
  campaignKey?: string | null;
  senderHourlyLimit: number;
  campaignHourlyLimit?: number;
  globalHourlyLimit: number;
  minDelayMs: number;
  nowMs?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  reason: RateLimitReason;
  retryAfterMs: number;
  senderCount: number;
  campaignCount: number;
  globalCount: number;
}

export interface RateLimiterOptions {
  keyPrefix?: string;
  windowMs?: number;
  redisClient?: Redis;
}

const DEFAULT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

const ACQUIRE_SEND_SLOT_LUA = `
local function readWindow(key, nowMs)
  local vals = redis.call('HMGET', key, 'count', 'resetAt')
  local count = tonumber(vals[1] or '0')
  local resetAt = tonumber(vals[2] or '0')
  if resetAt == 0 or nowMs >= resetAt then
    return 0, 0
  end
  return count, resetAt
end

local function incrementWindow(key, count, resetAt, nowMs, windowMs, keyTtlMs)
  if resetAt == 0 or nowMs >= resetAt then
    local newResetAt = nowMs + windowMs
    redis.call('HSET', key, 'count', '1', 'resetAt', tostring(newResetAt))
    redis.call('PEXPIRE', key, keyTtlMs)
    return 1
  end
  local newCount = redis.call('HINCRBY', key, 'count', 1)
  redis.call('PEXPIRE', key, math.max(1000, (resetAt - nowMs) + 60000))
  return newCount
end

local nowMs         = tonumber(ARGV[1])
local senderLimit   = tonumber(ARGV[2])
local globalLimit   = tonumber(ARGV[3])
local minDelayMs    = tonumber(ARGV[4])
local windowMs      = tonumber(ARGV[5])
local keyTtlMs      = tonumber(ARGV[6])
local campaignLimit = tonumber(ARGV[7])
local hasCampaign   = tonumber(ARGV[8])

local senderCount, senderResetAt     = readWindow(KEYS[1], nowMs)
local globalCount, globalResetAt     = readWindow(KEYS[2], nowMs)
local nextSlotMs                     = tonumber(redis.call('GET', KEYS[3]) or '0')
local campaignCount, campaignResetAt = 0, 0
if hasCampaign == 1 then
  campaignCount, campaignResetAt = readWindow(KEYS[4], nowMs)
end

if senderLimit > 0 and senderCount >= senderLimit then
  local waitMs = math.max(1, senderResetAt - nowMs)
  return { 0, 'SENDER_HOURLY_LIMIT', waitMs, senderCount, campaignCount, globalCount }
end

if hasCampaign == 1 and campaignLimit > 0 and campaignCount >= campaignLimit then
  local waitMs = math.max(1, campaignResetAt - nowMs)
  return { 0, 'CAMPAIGN_HOURLY_LIMIT', waitMs, senderCount, campaignCount, globalCount }
end

if globalLimit > 0 and globalCount >= globalLimit then
  local waitMs = math.max(1, globalResetAt - nowMs)
  return { 0, 'GLOBAL_HOURLY_LIMIT', waitMs, senderCount, campaignCount, globalCount }
end

if minDelayMs > 0 and nowMs < nextSlotMs then
  local waitMs = math.max(1, nextSlotMs - nowMs)
  return { 0, 'MIN_DELAY', waitMs, senderCount, campaignCount, globalCount }
end

local newSender   = incrementWindow(KEYS[1], senderCount, senderResetAt, nowMs, windowMs, keyTtlMs)
local newCampaign = campaignCount
if hasCampaign == 1 then
  newCampaign = incrementWindow(KEYS[4], campaignCount, campaignResetAt, nowMs, windowMs, keyTtlMs)
end
local newGlobal   = incrementWindow(KEYS[2], globalCount, globalResetAt, nowMs, windowMs, keyTtlMs)

if minDelayMs > 0 then
  local nextAllowed = nowMs + minDelayMs
  local delayTtlMs = minDelayMs + 60000
  redis.call('SET', KEYS[3], tostring(nextAllowed), 'PX', delayTtlMs)
end

return { 1, 'ALLOWED', 0, newSender, newCampaign, newGlobal }
`;

export class RedisRateLimiter {
  private readonly keyPrefix: string;
  private readonly windowMs: number;
  private readonly client: Redis;
  private readonly ownsClient: boolean;

  constructor(options: RateLimiterOptions = {}) {
    this.keyPrefix = options.keyPrefix ?? 'reachinbox:rl';
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    if (options.redisClient) {
      this.client = options.redisClient;
      this.ownsClient = false;
    } else {
      this.client = new Redis({
        host: config.redis.host,
        port: config.redis.port,
        password: config.redis.password || undefined,
      });
      this.ownsClient = true;
    }
  }

  async acquireSendSlot(req: RateLimitCheckRequest): Promise<RateLimitDecision> {
    const nowMs = req.nowMs ?? Date.now();
    const keyTtlMs = Math.max(5000, this.windowMs + 60_000);

    const hasCampaign = Boolean(req.campaignKey);
    const senderHourlyKey = `${this.keyPrefix}:win:sender:${req.senderKey}`;
    const globalHourlyKey = `${this.keyPrefix}:win:global`;
    const delayKey = `${this.keyPrefix}:next_slot:${req.senderKey}`;
    const campaignHourlyKey = hasCampaign
      ? `${this.keyPrefix}:win:campaign:${req.campaignKey}`
      : `${this.keyPrefix}:win:campaign:none`;

    const raw = (await this.client.eval(
      ACQUIRE_SEND_SLOT_LUA,
      4,
      senderHourlyKey,
      globalHourlyKey,
      delayKey,
      campaignHourlyKey,
      String(nowMs),
      String(req.senderHourlyLimit),
      String(req.globalHourlyLimit),
      String(req.minDelayMs),
      String(this.windowMs),
      String(keyTtlMs),
      String(req.campaignHourlyLimit ?? 0),
      hasCampaign ? '1' : '0',
    )) as [number, RateLimitReason, number, number, number, number];

    return {
      allowed: raw[0] === 1,
      reason: raw[1],
      retryAfterMs: raw[2],
      senderCount: raw[3],
      campaignCount: raw[4],
      globalCount: raw[5],
    };
  }

  async close(): Promise<void> {
    if (this.ownsClient && this.client.status !== 'end') {
      await this.client.quit();
    }
  }
}

let sharedRateLimiter: RedisRateLimiter | null = null;

export function getRateLimiter(): RedisRateLimiter {
  if (!sharedRateLimiter) {
    sharedRateLimiter = new RedisRateLimiter();
  }
  return sharedRateLimiter;
}

export async function closeRateLimiter(): Promise<void> {
  if (sharedRateLimiter) {
    await sharedRateLimiter.close();
    sharedRateLimiter = null;
  }
}
