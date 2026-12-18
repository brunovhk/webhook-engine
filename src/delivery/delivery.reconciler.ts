import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DeliveryQueue } from './delivery.queue';

export const RECONCILE_INTERVAL_MS = 30_000;
const BATCH_SIZE = 500;

/**
 * Re-enqueues pending deliveries whose job may have been lost, for instance
 * when Redis was unavailable right after the event was committed.
 */
@Injectable()
export class DeliveryReconciler
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DeliveryReconciler.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: DeliveryQueue,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.reconcile().catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        this.logger.error(`Reconciliation failed: ${reason}`);
      });
    }, RECONCILE_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async reconcile(now: Date = new Date()): Promise<void> {
    const cutoff = new Date(now.getTime() - RECONCILE_INTERVAL_MS);
    let cursor: string | undefined;

    do {
      const batch = await this.prisma.delivery.findMany({
        where: {
          status: 'PENDING',
          updatedAt: { lt: cutoff },
          OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lt: cutoff } }],
          ...(cursor && { id: { gt: cursor } }),
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
      });
      if (batch.length > 0) {
        await this.queue.enqueue(batch.map(({ id }) => id));
      }
      cursor = batch.length === BATCH_SIZE ? batch.at(-1)?.id : undefined;
    } while (cursor);
  }
}
