import { ExecutionContext, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { DemoSessionRateLimitGuard } from './demo-session-rate-limit.guard';
import { IngestRateLimitGuard } from './ingest-rate-limit.guard';
import { RateLimiterService } from './rate-limiter.service';
import { ReplayRateLimitGuard } from './replay-rate-limit.guard';

describe('rate limit guards', () => {
  const consume = jest.fn<Promise<number>, [string, number, number]>();
  const setHeader = jest.fn();
  const limiter = { consume } as unknown as RateLimiterService;
  const config = new ConfigService<Env, true>({
    INGEST_RATE_LIMIT_PER_MINUTE: 600,
    DEMO_SESSION_RATE_LIMIT_PER_MINUTE: 10,
    REPLAY_RATE_LIMIT_PER_MINUTE: 7,
  });
  const context = (request: object): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ setHeader }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();
    consume.mockResolvedValue(0);
  });

  it.each([
    ['ingestion', new IngestRateLimitGuard(limiter, config), 'ingest:t1', 600],
    ['replay', new ReplayRateLimitGuard(limiter, config), 'replay:t1', 7],
  ] as const)('limits %s per tenant', async (_name, guard, key, max) => {
    await expect(guard.canActivate(context({ tenantId: 't1' }))).resolves.toBe(
      true,
    );

    expect(consume).toHaveBeenCalledWith(key, max, 60_000);
  });

  it('limits demo sessions per IPv6 network, not per address', async () => {
    const guard = new DemoSessionRateLimitGuard(limiter, config);

    await guard.canActivate(context({ ip: '2001:db8:1:2:aaaa::1' }));
    await guard.canActivate(context({ ip: '2001:db8:1:2:bbbb::2' }));

    const keys = consume.mock.calls.map(([key]) => key);
    expect(keys[0]).toBe(keys[1]);
  });

  it('limits demo sessions per client address', async () => {
    const guard = new DemoSessionRateLimitGuard(limiter, config);

    await guard.canActivate(context({ ip: '203.0.113.9' }));

    expect(consume).toHaveBeenCalledWith(
      'demo-session:203.0.113.9',
      10,
      60_000,
    );
  });

  it('answers 429 with Retry-After once the limit is spent', async () => {
    consume.mockResolvedValue(2500);
    const guard = new IngestRateLimitGuard(limiter, config);

    await expect(
      guard.canActivate(context({ tenantId: 't1' })),
    ).rejects.toThrow(HttpException);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', 3);
  });
});
