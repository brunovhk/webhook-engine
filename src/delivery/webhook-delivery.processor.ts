import { Processor, WorkerHost } from '@nestjs/bullmq';
import { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DelayedError, Job } from 'bullmq';
import { Env } from '../config/env';
import { DELIVERY_QUEUE, DeliveryJob } from './delivery.queue';
import {
  DeliveryService,
  RetryableDeliveryError,
  ThrottledDeliveryError,
} from './delivery.service';
import { computeBackoffMs } from './domain/backoff';

const FALLBACK_BACKOFF_MS = 2000;

@Processor(DELIVERY_QUEUE, {
  settings: {
    backoffStrategy: (attemptsMade, _type, error) =>
      error instanceof RetryableDeliveryError
        ? error.delayMs
        : computeBackoffMs(attemptsMade, FALLBACK_BACKOFF_MS),
  },
})
export class WebhookDeliveryProcessor
  extends WorkerHost
  implements OnApplicationBootstrap, OnModuleDestroy
{
  constructor(
    private readonly deliveries: DeliveryService,
    private readonly config: ConfigService<Env, true>,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    this.worker.concurrency = this.config.get('WORKER_CONCURRENCY', {
      infer: true,
    });
  }

  // Drain in-flight jobs before the database disconnects.
  async onModuleDestroy(): Promise<void> {
    await this.worker.close();
  }

  async process(job: Job<DeliveryJob>, token?: string): Promise<void> {
    const { slotAt, ...data } = job.data;
    // A slot is good for one send: a retry has to book again.
    if (slotAt !== undefined) {
      await job.updateData(data);
    }
    try {
      await this.deliveries.deliver(data.deliveryId, {
        slotAt,
        retryBase: data.retryBase,
      });
    } catch (error: unknown) {
      if (!(error instanceof ThrottledDeliveryError)) {
        throw error;
      }
      const reserved = Date.now() + error.delayMs;
      await job.updateData({ ...data, slotAt: reserved });
      // `DelayedError` tells BullMQ this was not a failed attempt.
      await job.moveToDelayed(reserved, token);
      throw new DelayedError();
    }
  }
}
