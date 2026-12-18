import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DeliveryQueueModule } from '../delivery/delivery-queue.module';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

@Module({
  imports: [AuthModule, DeliveryQueueModule],
  controllers: [EventsController],
  providers: [EventsService],
})
export class EventsModule {}
