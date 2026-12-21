import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { Env } from '../config/env';
import { RedisService } from '../redis/redis.service';

// Sliding window log. Atomic, and timed by the Redis clock so that every
// process agrees on the window. Returns 0 when allowed, otherwise the
// milliseconds until a slot frees up.
const SLIDING_WINDOW = `
local key = KEYS[1]
local window = tonumber(ARGV[1])
local max = tonumber(ARGV[2])
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count < max then
  redis.call('ZADD', key, now, ARGV[3])
  redis.call('PEXPIRE', key, window)
  return 0
end

local blocking = redis.call('ZRANGE', key, count - max, count - max, 'WITHSCORES')
return math.max(1, tonumber(blocking[2]) + window - now)
`;

// Like the above, but never refuses: it books the earliest free slot, which may
// lie in the future, and returns how long until it opens. Each caller therefore
// gets its own time instead of all of them retrying together.
const RESERVE_SLOT = `
local key = KEYS[1]
local window = tonumber(ARGV[1])
local max = tonumber(ARGV[2])
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
-- A caller booking again gives up its old slot first.
redis.call('ZREM', key, ARGV[3])
local count = redis.call('ZCARD', key)
local slot = now
if count >= max then
  local blocking = redis.call('ZRANGE', key, count - max, count - max, 'WITHSCORES')
  slot = math.max(now, tonumber(blocking[2]) + window)
end
redis.call('ZADD', key, slot, ARGV[3])
redis.call('PEXPIRE', key, slot - now + window)
return slot - now
`;

@Injectable()
export class RateLimiterService {
  constructor(
    private readonly redis: RedisService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Takes a slot, or returns how long to wait in milliseconds. */
  async consume(key: string, max: number, windowMs: number): Promise<number> {
    return this.run(SLIDING_WINDOW, key, max, windowMs);
  }

  /**
   * Always takes a slot and returns how long until it opens. `owner` holds at
   * most one slot per key.
   */
  async reserve(
    key: string,
    max: number,
    windowMs: number,
    owner: string,
  ): Promise<number> {
    return this.run(RESERVE_SLOT, key, max, windowMs, owner);
  }

  private async run(
    script: string,
    key: string,
    max: number,
    windowMs: number,
    member: string = randomUUID(),
  ): Promise<number> {
    const prefix = this.config.get('QUEUE_PREFIX', { infer: true });
    const result = await this.redis.evaluate(
      script,
      [`${prefix}:ratelimit:${key}`],
      [windowMs, max, member],
    );
    return Number(result);
  }
}
