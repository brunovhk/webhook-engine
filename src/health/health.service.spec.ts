import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { HEALTH_TIMEOUT_MS, HealthService } from './health.service';

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

describe('HealthService', () => {
  const queryRaw = jest.fn<Promise<unknown>, []>();
  const ping = jest.fn<Promise<void>, []>();
  let service: HealthService;

  beforeEach(async () => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    queryRaw.mockResolvedValue([]);
    ping.mockResolvedValue();

    const moduleRef = await Test.createTestingModule({
      providers: [
        HealthService,
        { provide: PrismaService, useValue: { $queryRaw: queryRaw } },
        { provide: RedisService, useValue: { ping } },
      ],
    }).compile();
    service = moduleRef.get(HealthService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports ok when both dependencies respond', async () => {
    await expect(service.check()).resolves.toEqual({
      status: 'ok',
      checks: { postgres: 'up', redis: 'up' },
    });
  });

  it('reports the failing dependency', async () => {
    queryRaw.mockRejectedValue(new Error('connection refused'));

    await expect(service.check()).resolves.toEqual({
      status: 'error',
      checks: { postgres: 'down', redis: 'up' },
    });
  });

  it('marks a hanging dependency as down', async () => {
    jest.useFakeTimers();
    ping.mockReturnValue(new Promise<void>(() => undefined));

    const result = service.check();
    await jest.advanceTimersByTimeAsync(HEALTH_TIMEOUT_MS);

    await expect(result).resolves.toEqual({
      status: 'error',
      checks: { postgres: 'up', redis: 'down' },
    });
  });
});
