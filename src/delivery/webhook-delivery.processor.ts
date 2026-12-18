import { Processor, WorkerHost } from '@nestjs/bullmq';
import { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job } from 'bullmq';
import { Env } from '../config/env';
import { DELIVERY_QUEUE, DeliveryJob } from './delivery.queue';
import { DeliveryService, RetryableDeliveryError } from './delivery.service';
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

  async process(job: Job<DeliveryJob>): Promise<void> {
    await this.deliveries.deliver(job.data.deliveryId);
  }
}
