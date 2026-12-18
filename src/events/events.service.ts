import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { DeliveryQueue } from '../delivery/delivery.queue';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEventDto } from './dto/create-event.dto';
import { EventResponseDto } from './dto/event-response.dto';

export const ENQUEUE_TIMEOUT_MS = 2000;

export interface IngestResult {
  event: EventResponseDto;
  replayed: boolean;
}

/** PostgreSQL `jsonb` rejects the NUL character. */
function containsNul(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.includes('\u0000');
  }
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return Object.entries(value).some(
    ([key, item]) => containsNul(key) || containsNul(item),
  );
}

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: DeliveryQueue,
  ) {}

  async ingest(
    tenantId: string,
    dto: CreateEventDto,
    idempotencyKey?: string,
  ): Promise<IngestResult> {
    if (containsNul(dto.payload)) {
      throw new BadRequestException('payload must not contain NUL characters');
    }
    if (idempotencyKey !== undefined) {
      const previous = await this.replay(tenantId, dto, idempotencyKey);
      if (previous) {
        return previous;
      }
    }

    try {
      return await this.create(tenantId, dto, idempotencyKey);
    } catch (error: unknown) {
      // Lost the race against a concurrent request with the same key.
      if (
        idempotencyKey !== undefined &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const previous = await this.replay(tenantId, dto, idempotencyKey);
        if (previous) {
          return previous;
        }
      }
      throw error;
    }
  }

  private async create(
    tenantId: string,
    dto: CreateEventDto,
    idempotencyKey?: string,
  ): Promise<IngestResult> {
    const endpoints = await this.prisma.webhookEndpoint.findMany({
      where: {
        tenantId,
        deletedAt: null,
        isActive: true,
        eventTypes: { hasSome: [dto.eventType, '*'] },
      },
      select: { id: true },
    });

    // A nested write is atomic: the event never exists without its deliveries.
    const event = await this.prisma.webhookEvent.create({
      data: {
        tenantId,
        eventType: dto.eventType,
        payload: dto.payload as Prisma.InputJsonObject,
        idempotencyKey,
        status: endpoints.length > 0 ? 'PENDING' : 'DELIVERED',
        deliveries: {
          create: endpoints.map(({ id }) => ({ endpointId: id })),
        },
      },
      include: { deliveries: { select: { id: true } } },
    });
    await this.enqueue(event.deliveries.map(({ id }) => id));

    return {
      event: {
        id: event.id,
        status: event.status,
        deliveries: event.deliveries.length,
      },
      replayed: false,
    };
  }

  private async replay(
    tenantId: string,
    dto: CreateEventDto,
    idempotencyKey: string,
  ): Promise<IngestResult | null> {
    const event = await this.prisma.webhookEvent.findUnique({
      where: { tenantId_idempotencyKey: { tenantId, idempotencyKey } },
      include: { _count: { select: { deliveries: true } } },
    });
    if (!event) {
      return null;
    }

    const payload: unknown = JSON.parse(JSON.stringify(dto.payload));
    if (
      event.eventType !== dto.eventType ||
      !isDeepStrictEqual(event.payload, payload)
    ) {
      throw new ConflictException(
        'Idempotency-Key was already used with a different request',
      );
    }

    return {
      event: {
        id: event.id,
        status: event.status,
        deliveries: event._count.deliveries,
      },
      replayed: true,
    };
  }

  // The event is already committed: a queue outage must not fail the request.
  // The reconciler picks the deliveries up later.
  private async enqueue(deliveryIds: string[]): Promise<void> {
    if (deliveryIds.length === 0) {
      return;
    }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('timed out')),
        ENQUEUE_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([this.queue.enqueue(deliveryIds), timeout]);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`Could not enqueue deliveries: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
