import { InternalServerErrorException } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { FLAKY_FAILURES, SandboxService } from './sandbox.service';

describe('SandboxService', () => {
  const counts = new Map<string, number>();
  const service = new SandboxService({
    incrementWithTtl: (key: string) => {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return Promise.resolve(next);
    },
  } as unknown as RedisService);

  beforeEach(() => counts.clear());

  afterEach(() => jest.useRealTimers());

  it('fails the first attempts of an event and then succeeds', async () => {
    for (let attempt = 1; attempt <= FLAKY_FAILURES; attempt += 1) {
      await expect(service.failFirstAttempts('ep', 'ev')).rejects.toThrow(
        InternalServerErrorException,
      );
    }

    await expect(
      service.failFirstAttempts('ep', 'ev'),
    ).resolves.toBeUndefined();
  });

  it('counts each event and endpoint separately', async () => {
    await expect(service.failFirstAttempts('ep', 'one')).rejects.toThrow();

    await expect(service.failFirstAttempts('ep', 'two')).rejects.toThrow();
    await expect(service.failFirstAttempts('other', 'one')).rejects.toThrow();
  });

  it('waits for the requested time', async () => {
    jest.useFakeTimers();
    let done = false;

    const waiting = service.delay(500).then(() => {
      done = true;
    });
    await jest.advanceTimersByTimeAsync(499);
    expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await waiting;

    expect(done).toBe(true);
  });
});
