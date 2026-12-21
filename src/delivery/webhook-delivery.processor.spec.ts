import { ConfigService } from '@nestjs/config';
import { DelayedError, Job } from 'bullmq';
import { Env } from '../config/env';
import { DeliveryJob } from './delivery.queue';
import {
  DeliveryService,
  RetryableDeliveryError,
  ThrottledDeliveryError,
} from './delivery.service';
import { WebhookDeliveryProcessor } from './webhook-delivery.processor';

jest.mock('./delivery.service', () => ({
  DeliveryService: class DeliveryService {},
  RetryableDeliveryError: class RetryableDeliveryError extends Error {},
  ThrottledDeliveryError: class ThrottledDeliveryError extends Error {
    constructor(readonly delayMs: number) {
      super('throttled');
    }
  },
}));

describe('WebhookDeliveryProcessor', () => {
  const deliver = jest.fn<
    Promise<void>,
    [string, { slotAt?: number; retryBase?: number }]
  >();
  const updateData = jest.fn<Promise<void>, [DeliveryJob]>();
  const moveToDelayed = jest.fn<Promise<void>, [number, string | undefined]>();
  const processor = new WebhookDeliveryProcessor(
    { deliver } as unknown as DeliveryService,
    new ConfigService<Env, true>({ WORKER_CONCURRENCY: 10 }),
  );
  const job = (data: DeliveryJob): Job<DeliveryJob> =>
    ({ data, updateData, moveToDelayed }) as unknown as Job<DeliveryJob>;

  beforeEach(() => {
    jest.resetAllMocks();
    deliver.mockResolvedValue();
    updateData.mockResolvedValue();
    moveToDelayed.mockResolvedValue();
  });

  afterEach(() => jest.useRealTimers());

  it('delivers with the retry budget the job was queued for', async () => {
    await processor.process(job({ deliveryId: 'd1', retryBase: 3 }));

    expect(deliver).toHaveBeenCalledWith('d1', {
      slotAt: undefined,
      retryBase: 3,
    });
    expect(updateData).not.toHaveBeenCalled();
  });

  it('spends a reserved slot once, keeping the retry budget', async () => {
    await processor.process(
      job({ deliveryId: 'd1', retryBase: 3, slotAt: 1234 }),
    );

    expect(updateData).toHaveBeenCalledWith({ deliveryId: 'd1', retryBase: 3 });
    expect(deliver).toHaveBeenCalledWith('d1', { slotAt: 1234, retryBase: 3 });
  });

  it('postpones a throttled delivery without failing the attempt', async () => {
    jest.useFakeTimers().setSystemTime(10_000);
    deliver.mockRejectedValue(new ThrottledDeliveryError(500));

    await expect(
      processor.process(job({ deliveryId: 'd1', retryBase: 3 }), 'token'),
    ).rejects.toBeInstanceOf(DelayedError);

    expect(updateData).toHaveBeenCalledWith({
      deliveryId: 'd1',
      retryBase: 3,
      slotAt: 10_500,
    });
    expect(moveToDelayed).toHaveBeenCalledWith(10_500, 'token');
  });

  it('lets a retryable failure reach BullMQ to be retried', async () => {
    const failure = new RetryableDeliveryError('HTTP 500', 2000);
    deliver.mockRejectedValue(failure);

    await expect(processor.process(job({ deliveryId: 'd1' }))).rejects.toBe(
      failure,
    );
    expect(moveToDelayed).not.toHaveBeenCalled();
  });
});
