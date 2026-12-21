import { Logger } from '@nestjs/common';
import { DeliveryQueue, QueuedDelivery } from './delivery.queue';
import {
  bestEffort,
  enqueueBestEffort,
  QUEUE_TIMEOUT_MS,
} from './enqueue-best-effort';

describe('best-effort queue work', () => {
  const error = jest.fn();
  const logger = { error } as unknown as Logger;
  const enqueue = jest.fn<Promise<void>, [readonly QueuedDelivery[]]>();
  const queue = { enqueue } as unknown as DeliveryQueue;

  beforeEach(() => {
    jest.resetAllMocks();
    enqueue.mockResolvedValue();
  });
  afterEach(() => jest.useRealTimers());

  it('queues the deliveries', async () => {
    const deliveries = [{ id: 'd1', retryBase: 2 }];

    await enqueueBestEffort(queue, deliveries, logger);

    expect(enqueue).toHaveBeenCalledWith(deliveries);
    expect(error).not.toHaveBeenCalled();
  });

  it('does not touch the queue when there is nothing to queue', async () => {
    await enqueueBestEffort(queue, [], logger);

    expect(enqueue).not.toHaveBeenCalled();
  });

  it('logs instead of throwing when the queue fails', async () => {
    enqueue.mockRejectedValue(new Error('connection lost'));

    await expect(
      enqueueBestEffort(queue, [{ id: 'd1', retryBase: 0 }], logger),
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      'Could not enqueue deliveries: connection lost',
    );
  });

  it('gives up on a queue that never answers', async () => {
    jest.useFakeTimers();

    const result = bestEffort(
      () => new Promise(() => undefined),
      'clear entries',
      logger,
    );
    await jest.advanceTimersByTimeAsync(QUEUE_TIMEOUT_MS);

    await expect(result).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith('Could not clear entries: timed out');
  });
});
