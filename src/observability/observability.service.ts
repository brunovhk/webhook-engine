import { Injectable, NotFoundException } from '@nestjs/common';
import {
  PaginationQueryDto,
  pageArgs,
  pageMeta,
} from '../common/dto/pagination.dto';
import { DeliveryAttempt, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  ListDeadLettersQueryDto,
  ListEventsQueryDto,
  MetricsQueryDto,
} from './dto/queries.dto';
import {
  AttemptDto,
  DeadLetterListResponseDto,
  EventAttemptsResponseDto,
  EventDto,
  EventListResponseDto,
  MetricsSummaryDto,
} from './dto/responses.dto';
import { summarizeDeliveries } from './metrics';

const DEFAULT_METRICS_WINDOW_MS = 24 * 60 * 60 * 1000;

const EVENT_FIELDS = {
  id: true,
  eventType: true,
  status: true,
  payload: true,
  idempotencyKey: true,
  createdAt: true,
} satisfies Prisma.WebhookEventSelect;

@Injectable()
export class ObservabilityService {
  constructor(private readonly prisma: PrismaService) {}

  async listEvents(
    tenantId: string,
    query: ListEventsQueryDto,
  ): Promise<EventListResponseDto> {
    const { status, eventType, endpointId, from, to } = query;
    const where: Prisma.WebhookEventWhereInput = {
      tenantId,
      status,
      eventType,
      createdAt: { gte: from, lte: to },
      ...(endpointId && { deliveries: { some: { endpointId } } }),
    };
    const [events, total] = await this.prisma.$transaction([
      this.prisma.webhookEvent.findMany({
        where,
        select: {
          ...EVENT_FIELDS,
          deliveries: {
            select: { endpointId: true, status: true, attemptCount: true },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.webhookEvent.count({ where }),
    ]);

    return { data: events, meta: pageMeta(query, total) };
  }

  async findAttempts(
    tenantId: string,
    eventId: string,
    query: PaginationQueryDto,
  ): Promise<EventAttemptsResponseDto> {
    const event: EventDto | null = await this.prisma.webhookEvent.findFirst({
      where: { id: eventId, tenantId },
      select: EVENT_FIELDS,
    });
    if (!event) {
      throw new NotFoundException('Event not found');
    }
    const where = { delivery: { eventId } };
    const [attempts, total] = await this.prisma.$transaction([
      this.prisma.deliveryAttempt.findMany({
        where,
        include: {
          delivery: {
            select: {
              endpointId: true,
              endpoint: { select: { url: true } },
            },
          },
        },
        orderBy: [
          { startedAt: 'asc' },
          { attemptNumber: 'asc' },
          { id: 'asc' },
        ],
        ...pageArgs(query),
      }),
      this.prisma.deliveryAttempt.count({ where }),
    ]);

    return {
      event,
      attempts: attempts.map((attempt) => ({
        ...this.toAttempt(attempt),
        endpointId: attempt.delivery.endpointId,
        endpointUrl: attempt.delivery.endpoint.url,
      })),
      meta: pageMeta(query, total),
    };
  }

  async listDeadLetters(
    tenantId: string,
    query: ListDeadLettersQueryDto,
  ): Promise<DeadLetterListResponseDto> {
    const { endpointId, eventType } = query;
    const where: Prisma.DeliveryWhereInput = {
      status: 'DEAD_LETTERED',
      endpointId,
      event: { tenantId, eventType },
    };
    const [deliveries, total] = await this.prisma.$transaction([
      this.prisma.delivery.findMany({
        where,
        include: {
          event: { select: { eventType: true } },
          endpoint: { select: { url: true } },
          attempts: { orderBy: { attemptNumber: 'desc' }, take: 1 },
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.delivery.count({ where }),
    ]);

    return {
      data: deliveries.map((delivery) => {
        const [last] = delivery.attempts;
        return {
          deliveryId: delivery.id,
          eventId: delivery.eventId,
          eventType: delivery.event.eventType,
          endpointId: delivery.endpointId,
          endpointUrl: delivery.endpoint.url,
          attemptCount: delivery.attemptCount,
          failureReason: delivery.lastError,
          deadLetteredAt: delivery.updatedAt,
          lastAttempt: last ? this.toAttempt(last) : null,
        };
      }),
      meta: pageMeta(query, total),
    };
  }

  async summarize(
    tenantId: string,
    query: MetricsQueryDto,
  ): Promise<MetricsSummaryDto> {
    const to = query.to ?? new Date();
    const from =
      query.from ?? new Date(to.getTime() - DEFAULT_METRICS_WINDOW_MS);
    const window = { gte: from, lte: to };
    const tenant = { event: { tenantId } };

    const [groups, latency, queueDepth, dlqCount] = await Promise.all([
      this.prisma.delivery.groupBy({
        by: ['status'],
        where: { ...tenant, createdAt: window },
        _count: { _all: true },
      }),
      this.prisma.deliveryAttempt.aggregate({
        where: { delivery: tenant, createdAt: window },
        _avg: { latencyMs: true },
      }),
      this.prisma.delivery.count({ where: { ...tenant, status: 'PENDING' } }),
      this.prisma.delivery.count({
        where: { ...tenant, status: 'DEAD_LETTERED' },
      }),
    ]);
    const average = latency._avg.latencyMs;

    return {
      from,
      to,
      ...summarizeDeliveries(
        groups.map(({ status, _count }) => ({ status, count: _count._all })),
      ),
      averageLatencyMs: average === null ? null : Math.round(average),
      queueDepth,
      dlqCount,
    };
  }

  private toAttempt(attempt: DeliveryAttempt): AttemptDto {
    return {
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      httpStatusCode: attempt.httpStatusCode,
      latencyMs: attempt.latencyMs,
      responseBodySnippet: attempt.responseBodySnippet,
      errorMessage: attempt.errorMessage,
      startedAt: attempt.startedAt,
      completedAt: attempt.completedAt,
    };
  }
}
