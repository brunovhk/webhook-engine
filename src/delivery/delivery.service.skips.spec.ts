import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { SignatureService } from '../signing/signature.service';
import { DeliveryQueue } from './delivery.queue';
import { DeliveryService } from './delivery.service';
import { SendResult, sendWebhook } from './http-delivery';

jest.mock('./http-delivery', () => ({ sendWebhook: jest.fn() }));

// A delivery that is not waiting to be sent must never reach the endpoint.
describe('DeliveryService jobs with nothing to send', () => {
  const send = jest.mocked(sendWebhook);
  const deadLetter = jest.fn<Promise<void>, [unknown]>();
  const findUnique = jest.fn<Promise<unknown>, [unknown]>();

  const run = (): Promise<void> =>
    new DeliveryService(
      { delivery: { findUnique } } as unknown as PrismaService,
      { decrypt: () => 'plain' } as unknown as SecretCipher,
      new SignatureService(),
      { deadLetter } as unknown as DeliveryQueue,
      new ConfigService<Env, true>({}),
      {} as unknown as RateLimiterService,
    ).deliver('delivery-1');

  beforeEach(() => {
    jest.resetAllMocks();
    const sent: SendResult = { statusCode: 200, latencyMs: 1 };
    send.mockResolvedValue(sent);
  });

  it('ignores a delivery that no longer exists', async () => {
    findUnique.mockResolvedValue(null);

    await run();

    expect(send).not.toHaveBeenCalled();
    expect(deadLetter).not.toHaveBeenCalled();
  });

  it('moves a dead-lettered delivery to the DLQ again instead of sending', async () => {
    const delivery = {
      id: 'delivery-1',
      status: 'DEAD_LETTERED',
      retryBase: 0,
    };
    findUnique.mockResolvedValue(delivery);

    await run();

    expect(deadLetter).toHaveBeenCalledWith(delivery);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(['SUCCESS', 'FAILED'])(
    'leaves a %s delivery alone',
    async (status) => {
      findUnique.mockResolvedValue({ id: 'delivery-1', status, retryBase: 0 });

      await run();

      expect(send).not.toHaveBeenCalled();
      expect(deadLetter).not.toHaveBeenCalled();
    },
  );
});
