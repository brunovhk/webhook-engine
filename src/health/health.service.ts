import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { DependencyStatus, HealthResponseDto } from './dto/health-response.dto';

export const HEALTH_TIMEOUT_MS = 2000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async check(): Promise<HealthResponseDto> {
    const [postgres, redis] = await Promise.all([
      this.probe('postgres', async () => this.prisma.$queryRaw`SELECT 1`),
      this.probe('redis', () => this.redis.ping()),
    ]);
    const healthy = postgres === 'up' && redis === 'up';

    return { status: healthy ? 'ok' : 'error', checks: { postgres, redis } };
  }

  private async probe(
    name: string,
    run: () => Promise<unknown>,
  ): Promise<DependencyStatus> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('timed out')),
        HEALTH_TIMEOUT_MS,
      );
    });

    try {
      await Promise.race([run(), timeout]);
      return 'up';
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Health check failed for ${name}: ${reason}`);
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }
}
