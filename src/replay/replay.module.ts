import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DeliveryQueueModule } from '../delivery/delivery-queue.module';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { ReplayController } from './replay.controller';
import { ReplayService } from './replay.service';

@Module({
  imports: [AuthModule, DeliveryQueueModule, RateLimitModule],
  controllers: [ReplayController],
  providers: [ReplayService],
})
export class ReplayModule {}
