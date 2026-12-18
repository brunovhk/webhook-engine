import {
  Injectable,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Env } from '../config/env';
import { PrismaClient } from '../generated/prisma/client';

// Connections left over for queries that run outside delivery transactions.
export const SPARE_CONNECTIONS = 5;

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnApplicationShutdown
{
  constructor(config: ConfigService<Env, true>) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_URL', { infer: true }),
        connectionTimeoutMillis: 5000,
        // Every in-flight delivery may hold a connection to record its result.
        // Running out after the POST was sent would deliver it twice.
        max:
          config.get('WORKER_CONCURRENCY', { infer: true }) + SPARE_CONNECTIONS,
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  // Runs after `onModuleDestroy`, so in-flight jobs can still write.
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
