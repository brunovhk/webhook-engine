import { Module } from '@nestjs/common';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { SigningModule } from '../signing/signing.module';
import { DeliveryQueueModule } from './delivery-queue.module';
import { DeliveryReconciler } from './delivery.reconciler';
import { DeliveryService } from './delivery.service';
import { WebhookDeliveryProcessor } from './webhook-delivery.processor';

/** Queue consumers. Imported by the worker process only. */
@Module({
  imports: [DeliveryQueueModule, SigningModule, RateLimitModule],
  providers: [DeliveryService, DeliveryReconciler, WebhookDeliveryProcessor],
})
export class DeliveryModule {}
