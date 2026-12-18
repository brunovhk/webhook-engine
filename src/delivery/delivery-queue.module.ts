import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module';
import {
  DEAD_LETTER_QUEUE,
  DELIVERY_QUEUE,
  DeliveryQueue,
} from './delivery.queue';

@Module({
  imports: [
    QueueModule,
    BullModule.registerQueue(
      { name: DELIVERY_QUEUE },
      { name: DEAD_LETTER_QUEUE },
    ),
  ],
  providers: [DeliveryQueue],
  exports: [DeliveryQueue],
})
export class DeliveryQueueModule {}
