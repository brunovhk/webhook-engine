import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiError } from '../common/api-error';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { IngestRateLimitGuard } from '../rate-limit/ingest-rate-limit.guard';
import { CreateEventDto } from './dto/create-event.dto';
import { EventResponseDto } from './dto/event-response.dto';
import { EventsService } from './events.service';

const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

@ApiTags('events')
@ApiSecurity('api-key')
@Controller('events')
@UseGuards(AuthGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Post()
  @UseGuards(IngestRateLimitGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Ingest an event and fan it out to endpoints' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Makes the request safe to retry: the same key and payload returns the original event, the same key with another payload is a conflict. 1 to 255 characters, unique per tenant.',
    example: 'order-1042',
  })
  @ApiResponse({ status: HttpStatus.ACCEPTED, type: EventResponseDto })
  @ApiResponse({
    status: HttpStatus.OK,
    type: EventResponseDto,
    description: 'Replay of an earlier request with the same key',
    headers: {
      'Idempotent-Replayed': {
        description: 'Always `true` on this response',
        schema: { type: 'string', example: 'true' },
      },
    },
  })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiError(HttpStatus.UNAUTHORIZED)
  @ApiError(HttpStatus.CONFLICT)
  @ApiError(HttpStatus.TOO_MANY_REQUESTS)
  async create(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateEventDto,
    @Res({ passthrough: true }) response: Response,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<EventResponseDto> {
    if (
      idempotencyKey !== undefined &&
      (idempotencyKey.length === 0 ||
        idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH)
    ) {
      throw new BadRequestException(
        `Idempotency-Key must have 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
      );
    }

    const { event, replayed } = await this.events.ingest(
      tenantId,
      dto,
      idempotencyKey,
    );
    if (replayed) {
      response.status(HttpStatus.OK).setHeader('Idempotent-Replayed', 'true');
    }
    return event;
  }
}
