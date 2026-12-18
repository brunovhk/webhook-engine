import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { isPublicAddress } from '../endpoints/url-policy';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { SignatureService } from '../signing/signature.service';
import { DeliveryQueue } from './delivery.queue';
import { DeliveryService } from './delivery.service';
import { SendRequest, SendResult, sendWebhook } from './http-delivery';

jest.mock('./http-delivery', () => ({ sendWebhook: jest.fn() }));

const sandboxUrl = 'http://api:3000/sandbox/receiver/ok';

describe('DeliveryService target protection', () => {
  const send = jest.mocked(sendWebhook);
  const deadLetter = jest.fn<Promise<void>, [string]>();

  const deliver = async (
    nodeEnv: Env['NODE_ENV'],
    liveDemo: boolean,
    url: string,
  ): Promise<SendRequest | undefined> => {
    const delivery = {
      id: 'delivery-1',
      eventId: 'event-1',
      status: 'PENDING',
      attemptCount: 0,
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
        previousSecret: null,
        previousSecretExpiresAt: null,
      },
    };
    const service = new DeliveryService(
      {
        delivery: { findUnique: () => Promise.resolve(delivery) },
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
    );

    await service.deliver(delivery.id);
    return send.mock.calls[0]?.[0];
  };

  beforeEach(() => {
    jest.resetAllMocks();
    const delivered: SendResult = { statusCode: 200, latencyMs: 1 };
    send.mockResolvedValue(delivered);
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
    expect(deadLetter).toHaveBeenCalledWith('delivery-1');
  });
});
