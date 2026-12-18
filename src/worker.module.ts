import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module';
import { DeliveryModule } from './delivery/delivery.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [AppConfigModule, PrismaModule, RedisModule, DeliveryModule],
})
export class WorkerModule {}
