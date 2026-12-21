import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { isPublicAddress } from '../endpoints/url-policy';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { SignatureService } from '../signing/signature.service';
import { DeliveryQueue } from './delivery.queue';
import {
  DeliveryService,
  RetryableDeliveryError,
  ThrottledDeliveryError,
} from './delivery.service';
import { SendRequest, SendResult, sendWebhook } from './http-delivery';

jest.mock('./http-delivery', () => ({ sendWebhook: jest.fn() }));

const sandboxUrl = 'http://api:3000/sandbox/receiver/ok';

describe('DeliveryService target protection', () => {
  const send = jest.mocked(sendWebhook);
  const deadLetter = jest.fn<Promise<void>, [unknown]>();

  const reserve = jest.fn<Promise<number>, [string, number, number]>();
  const consume = jest.fn<Promise<number>, [string, number, number]>();
  const update = jest.fn<Promise<void>, [unknown]>();

  const deliver = async (
    nodeEnv: Env['NODE_ENV'],
    liveDemo: boolean,
    url: string,
    overrides: {
      attempts?: number;
      retryBase?: number;
      limit?: number;
      slotAt?: number;
      jobRetryBase?: number;
    } = {},
  ): Promise<SendRequest | undefined> => {
    const delivery = {
      id: 'delivery-1',
      eventId: 'event-1',
      status: 'PENDING',
      attemptCount: overrides.attempts ?? 0,
      retryBase: overrides.retryBase ?? 0,
      event: {
        id: 'event-1',
        eventType: 'order.created',
        payload: {},
        createdAt: new Date(),
      },
      endpoint: {
        id: 'endpoint-1',
        url,
        isActive: true,
        deletedAt: null,
        timeoutMs: 1000,
        secret: 'encrypted',
        rateLimitMax: overrides.limit ?? null,
        rateLimitWindowMs: overrides.limit ? 1000 : null,
        previousSecret: null,
        previousSecretExpiresAt: null,
      },
    };
    const service = new DeliveryService(
      {
        delivery: { findUnique: () => Promise.resolve(delivery), update },
        $transaction: () => Promise.resolve(),
      } as unknown as PrismaService,
      { decrypt: () => 'plain' } as unknown as SecretCipher,
      new SignatureService(),
      { deadLetter } as unknown as DeliveryQueue,
      new ConfigService<Env, true>({
        NODE_ENV: nodeEnv,
        LIVE_DEMO_ENABLED: liveDemo,
        SANDBOX_BASE_URL: 'http://api:3000',
        DELIVERY_MAX_ATTEMPTS: 3,
        DELIVERY_BACKOFF_BASE_MS: 10,
      }),
      { reserve, consume } as unknown as RateLimiterService,
    );

    await service.deliver(delivery.id, {
      slotAt: overrides.slotAt,
      retryBase: overrides.jobRetryBase,
    });
    return send.mock.calls[0]?.[0];
  };

  beforeEach(() => {
    jest.resetAllMocks();
    const delivered: SendResult = { statusCode: 200, latencyMs: 1 };
    send.mockResolvedValue(delivered);
    reserve.mockResolvedValue(0);
    consume.mockResolvedValue(0);
  });

  it('only connects to public addresses in production', async () => {
    const request = await deliver('production', false, 'https://example.com');

    expect(request?.isAddressAllowed).toBe(isPublicAddress);
  });

  it('allows local targets outside production', async () => {
    const request = await deliver('development', false, 'http://localhost');

    expect(request).toBeDefined();
    expect(request?.isAddressAllowed).toBeUndefined();
  });

  it('reaches the internal sandbox in live demo mode', async () => {
    const request = await deliver('production', true, sandboxUrl);

    expect(request?.url).toBe(sandboxUrl);
    expect(request?.isAddressAllowed).toBeUndefined();
  });

  it('never calls a non-sandbox target in live demo mode', async () => {
    const request = await deliver('production', true, 'https://example.com');

    expect(request).toBeUndefined();
    expect(deadLetter).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'delivery-1' }),
    );
  });

  it('postpones a throttled delivery without sending it', async () => {
    reserve.mockResolvedValue(400);

    await expect(
      deliver('development', false, 'http://localhost', { limit: 1 }),
    ).rejects.toThrow(ThrottledDeliveryError);
    expect(send).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('gives a replayed delivery a fresh retry budget', async () => {
    send.mockResolvedValue({ statusCode: 500, latencyMs: 1 });

    await expect(
      deliver('development', false, 'http://localhost', {
        attempts: 3,
        retryBase: 3,
      }),
    ).rejects.toThrow(RetryableDeliveryError);
    expect(deadLetter).not.toHaveBeenCalled();
  });

  it('sends on a reserved slot without booking another', async () => {
    const request = await deliver('development', false, 'http://localhost', {
      limit: 1,
      slotAt: Date.now(),
    });

    expect(request).toBeDefined();
    expect(reserve).not.toHaveBeenCalled();
  });

  it('sends a late job when the send window is free', async () => {
    const request = await deliver('development', false, 'http://localhost', {
      limit: 1,
      slotAt: Date.now() - 60_000,
    });

    expect(request).toBeDefined();
    expect(reserve).not.toHaveBeenCalled();
  });

  it('books again when a late job is refused', async () => {
    consume.mockResolvedValue(120);
    reserve.mockResolvedValue(400);

    await expect(
      deliver('development', false, 'http://localhost', {
        limit: 1,
        slotAt: Date.now() - 60_000,
      }),
    ).rejects.toThrow(ThrottledDeliveryError);
    expect(send).not.toHaveBeenCalled();
  });

  it('still holds the limit at send time for a reserved job', async () => {
    consume.mockResolvedValue(120);

    await expect(
      deliver('development', false, 'http://localhost', {
        limit: 1,
        slotAt: Date.now(),
      }),
    ).rejects.toThrow(ThrottledDeliveryError);
    expect(send).not.toHaveBeenCalled();
  });

  it('books a new slot when the send window is far from free', async () => {
    consume.mockResolvedValue(900);
    reserve.mockResolvedValue(5000);

    await expect(
      deliver('development', false, 'http://localhost', {
        limit: 1,
        slotAt: Date.now(),
      }),
    ).rejects.toMatchObject({ delayMs: 5000 });
  });

  it('keeps one send window per endpoint, whatever its settings', async () => {
    await deliver('development', false, 'http://localhost', { limit: 1 });

    expect(consume.mock.calls[0]?.[0]).toMatch(/^endpoint:[^:]+:sent$/);
  });

  it('ignores a job left over from before a replay', async () => {
    const request = await deliver('development', false, 'http://localhost', {
      attempts: 3,
      retryBase: 3,
      jobRetryBase: 0,
    });

    expect(request).toBeUndefined();
    expect(deadLetter).not.toHaveBeenCalled();
  });
});
