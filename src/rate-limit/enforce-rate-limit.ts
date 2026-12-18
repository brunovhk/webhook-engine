import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { RateLimiterService } from './rate-limiter.service';

const WINDOW_MS = 60_000;
const logger = new Logger('RateLimit');

/** Per-minute limit for HTTP routes. Fails open if Redis is unreachable. */
export async function enforcePerMinute(
  limiter: RateLimiterService,
  response: Response,
  key: string,
  max: number,
): Promise<void> {
  let retryAfter: number;
  try {
    retryAfter = await limiter.consume(key, max, WINDOW_MS);
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.warn(`Rate limit not enforced: ${reason}`);
    return;
  }

  if (retryAfter > 0) {
    response.setHeader('Retry-After', Math.ceil(retryAfter / 1000));
    throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
  }
}
