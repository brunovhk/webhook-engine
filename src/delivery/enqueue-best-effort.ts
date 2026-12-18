import { Logger } from '@nestjs/common';
import { DeliveryQueue } from './delivery.queue';

export const ENQUEUE_TIMEOUT_MS = 2000;

/**
 * For deliveries already committed as pending: a queue outage must not fail
 * the request, since the reconciler picks them up later.
 */
export async function enqueueBestEffort(
  queue: DeliveryQueue,
  deliveryIds: readonly string[],
  logger: Logger,
): Promise<void> {
  if (deliveryIds.length === 0) {
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('timed out')),
      ENQUEUE_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([queue.enqueue(deliveryIds), timeout]);
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.error(`Could not enqueue deliveries: ${reason}`);
  } finally {
    clearTimeout(timer);
  }
}
