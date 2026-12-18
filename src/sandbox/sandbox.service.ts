import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import { RedisService } from '../redis/redis.service';

export const FLAKY_FAILURES = 2;
const FLAKY_TTL_SECONDS = 3600;

@Injectable()
export class SandboxService {
  constructor(private readonly redis: RedisService) {}

  async failFirstAttempts(endpointId: string, eventId: string): Promise<void> {
    const attempt = await this.redis.incrementWithTtl(
      `sandbox:flaky:${endpointId}:${eventId}`,
      FLAKY_TTL_SECONDS,
    );
    if (attempt <= FLAKY_FAILURES) {
      throw new InternalServerErrorException(
        `Simulated failure ${attempt} of ${FLAKY_FAILURES}`,
      );
    }
  }

  async delay(milliseconds: number): Promise<void> {
    await sleep(milliseconds);
  }
}
