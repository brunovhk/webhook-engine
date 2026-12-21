import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Env } from '../config/env';

export const DELIVERY_QUEUE = 'webhook-delivery';
export const DEAD_LETTER_QUEUE = 'webhook-dlq';

export interface DeliveryJob {
  deliveryId: string;
  /** The retry budget the job was queued for; a replay changes it. */
  retryBase?: number;
  /** When the rate limit slot reserved for this job opens (epoch ms). */
  slotAt?: number;
}

export interface QueuedDelivery {
  id: string;
  retryBase: number;
}

// Each replay gets its own id, so it cannot collide with the job that
// dead-lettered the delivery and is still finishing.
export function jobId({ id, retryBase }: QueuedDelivery): string {
  return retryBase === 0 ? id : `${id}-r${retryBase}`;
}

@Injectable()
export class DeliveryQueue {
  constructor(
    @InjectQueue(DELIVERY_QUEUE) private readonly queue: Queue<DeliveryJob>,
    @InjectQueue(DEAD_LETTER_QUEUE)
    private readonly deadLetters: Queue<DeliveryJob>,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // Enqueueing the same delivery twice is a no-op.
  async enqueue(deliveries: readonly QueuedDelivery[]): Promise<void> {
    const attempts = this.config.get('DELIVERY_MAX_ATTEMPTS', { infer: true });
    await this.queue.addBulk(
      deliveries.map((delivery) => ({
        name: 'deliver',
        data: { deliveryId: delivery.id, retryBase: delivery.retryBase },
        opts: {
          jobId: jobId(delivery),
          attempts,
          backoff: { type: 'custom' },
          removeOnComplete: true,
          removeOnFail: true,
        },
      })),
    );
  }

  async removeDeadLetter(delivery: QueuedDelivery): Promise<void> {
    await this.deadLetters.remove(jobId(delivery));
  }

  async deadLetter(delivery: QueuedDelivery): Promise<void> {
    await this.deadLetters.add(
      'dead-letter',
      { deliveryId: delivery.id },
      { jobId: jobId(delivery) },
    );
  }
}
