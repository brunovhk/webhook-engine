import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { RateLimiterService } from './rate-limiter.service';

const WINDOW_MS = 60_000;
const LIMITER_TIMEOUT_MS = 1000;
const logger = new Logger('RateLimit');

// A stalled Redis neither answers nor fails, so waiting needs its own limit.
async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('timed out')),
      LIMITER_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Per-minute limit for HTTP routes. Fails open if Redis does not answer. */
export async function enforcePerMinute(
  limiter: RateLimiterService,
  response: Response,
  key: string,
  max: number,
): Promise<void> {
  let retryAfter: number;
  try {
    retryAfter = await withTimeout(limiter.consume(key, max, WINDOW_MS));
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
