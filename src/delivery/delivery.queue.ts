import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Env } from '../config/env';

export const DELIVERY_QUEUE = 'webhook-delivery';
export const DEAD_LETTER_QUEUE = 'webhook-dlq';

export interface DeliveryJob {
  deliveryId: string;
}

@Injectable()
export class DeliveryQueue {
  constructor(
    @InjectQueue(DELIVERY_QUEUE) private readonly queue: Queue<DeliveryJob>,
    @InjectQueue(DEAD_LETTER_QUEUE)
    private readonly deadLetters: Queue<DeliveryJob>,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // The job id is the delivery id, so enqueueing twice is a no-op.
  async enqueue(deliveryIds: readonly string[]): Promise<void> {
    const attempts = this.config.get('DELIVERY_MAX_ATTEMPTS', { infer: true });
    await this.queue.addBulk(
      deliveryIds.map((deliveryId) => ({
        name: 'deliver',
        data: { deliveryId },
        opts: {
          jobId: deliveryId,
          attempts,
          backoff: { type: 'custom' },
          removeOnComplete: true,
          removeOnFail: true,
        },
      })),
    );
  }

  async removeDeadLetter(deliveryId: string): Promise<void> {
    await this.deadLetters.remove(deliveryId);
  }

  async deadLetter(deliveryId: string): Promise<void> {
    await this.deadLetters.add(
      'dead-letter',
      { deliveryId },
      { jobId: deliveryId },
    );
  }
}
