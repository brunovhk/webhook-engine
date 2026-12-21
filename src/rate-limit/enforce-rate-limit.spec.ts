import { HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { enforcePerMinute } from './enforce-rate-limit';
import { RateLimiterService } from './rate-limiter.service';

describe('enforcePerMinute', () => {
  const consume = jest.fn<Promise<number>, [string, number, number]>();
  const setHeader = jest.fn();
  const enforce = (): Promise<void> =>
    enforcePerMinute(
      { consume } as unknown as RateLimiterService,
      { setHeader } as unknown as Response,
      'key',
      5,
    );

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it('lets a request within the limit through', async () => {
    consume.mockResolvedValue(0);

    await expect(enforce()).resolves.toBeUndefined();
    expect(consume).toHaveBeenCalledWith('key', 5, 60_000);
  });

  it('answers 429 with Retry-After in seconds', async () => {
    consume.mockResolvedValue(1500);

    await expect(enforce()).rejects.toThrow(HttpException);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', 2);
  });

  it('fails open when Redis is unavailable', async () => {
    consume.mockRejectedValue(new Error('down'));

    await expect(enforce()).resolves.toBeUndefined();
  });

  it('fails open when Redis never answers', async () => {
    jest.useFakeTimers();
    consume.mockImplementation(() => new Promise(() => undefined));

    const result = enforce();
    await jest.advanceTimersByTimeAsync(5000);

    await expect(result).resolves.toBeUndefined();
    jest.useRealTimers();
  }, 1000);
});
