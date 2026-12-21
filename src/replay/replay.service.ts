import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DeliveryQueue, QueuedDelivery } from '../delivery/delivery.queue';
import { bestEffort, enqueueBestEffort } from '../delivery/enqueue-best-effort';
import {
  lockEvent,
  RECORD_TRANSACTION,
  refreshEventStatus,
} from '../delivery/event-status.store';
import { DeliveryStatus, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEFAULT_REPLAY_LIMIT,
  MAX_REPLAY_LIMIT,
  ReplayDeadLettersDto,
  ReplayEventDto,
  ReplayResultDto,
} from './dto/replay.dto';

const ACTIVE_ENDPOINT = { deletedAt: null, isActive: true };

type ResetDelivery = QueuedDelivery & { previousRetryBase: number };

@Injectable()
export class ReplayService {
  private readonly logger = new Logger(ReplayService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: DeliveryQueue,
  ) {}

  async replayEvent(
    tenantId: string,
    eventId: string,
    { endpointId }: ReplayEventDto,
  ): Promise<ReplayResultDto> {
    const event = await this.prisma.webhookEvent.findFirst({
      where: { id: eventId, tenantId },
      select: { id: true },
    });
    if (!event) {
      throw new NotFoundException('Event not found');
    }
    return this.replay(
      { eventId, endpointId, event: { tenantId } },
      ['FAILED', 'DEAD_LETTERED'],
      MAX_REPLAY_LIMIT,
    );
  }

  async replayDeadLetters(
    tenantId: string,
    { endpointId, eventType, from, to, limit }: ReplayDeadLettersDto,
  ): Promise<ReplayResultDto> {
    return this.replay(
      {
        endpointId,
        createdAt: { gte: from, lte: to },
        event: { tenantId, eventType },
      },
      ['DEAD_LETTERED'],
      limit ?? DEFAULT_REPLAY_LIMIT,
    );
  }

  private async replay(
    filter: Prisma.DeliveryWhereInput,
    statuses: DeliveryStatus[],
    limit: number,
  ): Promise<ReplayResultDto> {
    const matching = { ...filter, status: { in: statuses } };
    const eligible = { ...matching, endpoint: ACTIVE_ENDPOINT };
    const candidates = await this.prisma.delivery.findMany({
      where: eligible,
      select: { id: true, eventId: true },
      // Least recently attempted first, so repeated batches move on.
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });

    const byEvent = new Map<string, string[]>();
    for (const { id, eventId } of candidates) {
      byEvent.set(eventId, [...(byEvent.get(eventId) ?? []), id]);
    }

    const replayed: ResetDelivery[] = [];
    for (const [eventId, ids] of byEvent) {
      replayed.push(...(await this.reset(eventId, ids, statuses)));
    }

    // Counted before queueing, so the worker cannot change the answer.
    const [remaining, total] = await this.prisma.$transaction(
      [
        this.prisma.delivery.count({ where: eligible }),
        this.prisma.delivery.count({ where: matching }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );

    await bestEffort(
      () =>
        Promise.all(
          replayed.map(({ id, previousRetryBase }) =>
            this.queue.removeDeadLetter({ id, retryBase: previousRetryBase }),
          ),
        ),
      'clear dead-letter entries',
      this.logger,
    );
    await enqueueBestEffort(this.queue, replayed, this.logger);

    return {
      replayed: replayed.length,
      skipped: total - remaining,
      remaining,
    };
  }

  // Reading under the event lock means two concurrent replays cannot both
  // pick up the same delivery.
  private async reset(
    eventId: string,
    ids: string[],
    statuses: DeliveryStatus[],
  ): Promise<ResetDelivery[]> {
    return this.prisma.$transaction(async (tx) => {
      await lockEvent(tx, eventId);
      const deliveries = await tx.delivery.findMany({
        where: { id: { in: ids }, status: { in: statuses } },
        select: { id: true, attemptCount: true, retryBase: true },
      });
      for (const { id, attemptCount } of deliveries) {
        await tx.delivery.update({
          where: { id },
          data: {
            status: 'PENDING',
            retryBase: attemptCount,
            lastError: null,
            nextAttemptAt: null,
          },
        });
      }
      await refreshEventStatus(tx, eventId);
      return deliveries.map(({ id, attemptCount, retryBase }) => ({
        id,
        retryBase: attemptCount,
        previousRetryBase: retryBase,
      }));
    }, RECORD_TRANSACTION);
  }
}
