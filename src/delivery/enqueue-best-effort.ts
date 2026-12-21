import { Logger } from '@nestjs/common';
import { DeliveryQueue, QueuedDelivery } from './delivery.queue';

export const QUEUE_TIMEOUT_MS = 2000;

/**
 * Queue commands wait while Redis is unreachable. This gives up on the wait,
 * logs and carries on, for work that must not hold up a request.
 */
export async function bestEffort(
  work: () => Promise<unknown>,
  description: string,
  logger: Logger,
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), QUEUE_TIMEOUT_MS);
  });
  try {
    await Promise.race([work(), timeout]);
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.error(`Could not ${description}: ${reason}`);
  } finally {
    clearTimeout(timer);
  }
}

/** For committed pending deliveries: the reconciler picks up any left over. */
export async function enqueueBestEffort(
  queue: DeliveryQueue,
  deliveries: readonly QueuedDelivery[],
  logger: Logger,
): Promise<void> {
  if (deliveries.length > 0) {
    await bestEffort(
      () => queue.enqueue(deliveries),
      'enqueue deliveries',
      logger,
    );
  }
}
