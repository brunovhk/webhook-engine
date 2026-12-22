import { ApiProperty } from '@nestjs/swagger';
import { PageMetaDto } from '../../common/dto/pagination.dto';
import { DeliveryStatus, EventStatus } from '../../generated/prisma/enums';

const UUID_EXAMPLE = '0e8f7a52-9b0a-4d6a-9c1b-3a8c1f2d7e44';
const DATE_EXAMPLE = '2026-01-15T12:00:00.000Z';

export class DeliverySummaryDto {
  @ApiProperty({ example: UUID_EXAMPLE })
  endpointId!: string;

  @ApiProperty({ enum: Object.values(DeliveryStatus), example: 'SUCCESS' })
  status!: DeliveryStatus;

  @ApiProperty({ example: 1 })
  attemptCount!: number;
}

export class EventDto {
  @ApiProperty({ example: UUID_EXAMPLE })
  id!: string;

  @ApiProperty({ example: 'order.created' })
  eventType!: string;

  @ApiProperty({ enum: Object.values(EventStatus), example: 'DELIVERED' })
  status!: EventStatus;

  @ApiProperty({ example: { orderId: 'ord_123' } })
  payload!: unknown;

  @ApiProperty({ type: String, nullable: true, example: 'order-1' })
  idempotencyKey!: string | null;

  @ApiProperty({ example: DATE_EXAMPLE })
  createdAt!: Date;
}

export class EventListItemDto extends EventDto {
  @ApiProperty({ type: [DeliverySummaryDto] })
  deliveries!: DeliverySummaryDto[];
}

export class EventListResponseDto {
  @ApiProperty({ type: [EventListItemDto] })
  data!: EventListItemDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}

export class AttemptDto {
  @ApiProperty({ example: 1 })
  attemptNumber!: number;

  @ApiProperty({ enum: Object.values(DeliveryStatus), example: 'FAILED' })
  status!: DeliveryStatus;

  @ApiProperty({ type: Number, nullable: true, example: 500 })
  httpStatusCode!: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 84 })
  latencyMs!: number | null;

  @ApiProperty({ type: String, nullable: true, example: 'Internal error' })
  responseBodySnippet!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'HTTP 500' })
  errorMessage!: string | null;

  @ApiProperty({ example: DATE_EXAMPLE })
  startedAt!: Date;

  @ApiProperty({ type: Date, nullable: true, example: DATE_EXAMPLE })
  completedAt!: Date | null;
}

export class EventAttemptDto extends AttemptDto {
  @ApiProperty({ example: UUID_EXAMPLE })
  endpointId!: string;

  @ApiProperty({ example: 'https://hooks.example.com/webhooks' })
  endpointUrl!: string;
}

export class EventAttemptsResponseDto {
  @ApiProperty({ type: EventDto })
  event!: EventDto;

  @ApiProperty({ type: [EventAttemptDto] })
  attempts!: EventAttemptDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}

export class DeadLetterDto {
  @ApiProperty({ example: UUID_EXAMPLE })
  deliveryId!: string;

  @ApiProperty({ example: UUID_EXAMPLE })
  eventId!: string;

  @ApiProperty({ example: 'order.created' })
  eventType!: string;

  @ApiProperty({ example: UUID_EXAMPLE })
  endpointId!: string;

  @ApiProperty({ example: 'https://hooks.example.com/webhooks' })
  endpointUrl!: string;

  @ApiProperty({ example: 5 })
  attemptCount!: number;

  @ApiProperty({ type: String, nullable: true, example: 'HTTP 500' })
  failureReason!: string | null;

  @ApiProperty({ example: DATE_EXAMPLE })
  deadLetteredAt!: Date;

  @ApiProperty({ type: AttemptDto, nullable: true })
  lastAttempt!: AttemptDto | null;
}

export class DeadLetterListResponseDto {
  @ApiProperty({ type: [DeadLetterDto] })
  data!: DeadLetterDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}

export class DeliveryCountsDto {
  @ApiProperty({ example: 100 })
  total!: number;

  @ApiProperty({ example: 95 })
  succeeded!: number;

  @ApiProperty({ example: 1 })
  failed!: number;

  @ApiProperty({ example: 2 })
  deadLettered!: number;

  @ApiProperty({ example: 2 })
  pending!: number;
}

export class MetricsSummaryDto {
  @ApiProperty({ example: DATE_EXAMPLE })
  from!: Date;

  @ApiProperty({ example: DATE_EXAMPLE })
  to!: Date;

  @ApiProperty({ type: DeliveryCountsDto })
  deliveries!: DeliveryCountsDto;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 0.9694,
    description: 'Share of finished deliveries; null when none has finished',
  })
  successRate!: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 0.0306 })
  failureRate!: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 120 })
  averageLatencyMs!: number | null;

  @ApiProperty({ example: 2, description: 'Pending deliveries right now' })
  queueDepth!: number;

  @ApiProperty({ example: 2, description: 'Dead-lettered deliveries in total' })
  dlqCount!: number;
}
