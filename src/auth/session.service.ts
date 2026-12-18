import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export const SESSION_COOKIE = 'demo_session';
export const SESSION_TTL_SECONDS = 3600;
export const DEMO_TENANT_ID = '00000000-0000-4000-8000-000000000001';

@Injectable()
export class SessionService {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {}

  async createDemoSession(): Promise<string> {
    await this.prisma.tenant.upsert({
      where: { id: DEMO_TENANT_ID },
      update: {},
      create: { id: DEMO_TENANT_ID, name: 'Live Demo', isDemo: true },
    });

    const sessionId = randomBytes(32).toString('base64url');
    await this.redis.setWithTtl(
      this.redisKey(sessionId),
      DEMO_TENANT_ID,
      SESSION_TTL_SECONDS,
    );
    return sessionId;
  }

  async findTenantId(sessionId: string): Promise<string | null> {
    return this.redis.get(this.redisKey(sessionId));
  }

  async destroy(sessionId: string): Promise<void> {
    await this.redis.delete(this.redisKey(sessionId));
  }

  private redisKey(sessionId: string): string {
    return `session:${createHash('sha256').update(sessionId).digest('hex')}`;
  }
}
