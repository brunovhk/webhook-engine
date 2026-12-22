import {
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { ApiError } from '../common/api-error';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import {
  ListDeadLettersQueryDto,
  ListEventsQueryDto,
  MetricsQueryDto,
} from './dto/queries.dto';
import {
  DeadLetterListResponseDto,
  EventAttemptsResponseDto,
  EventListResponseDto,
  MetricsSummaryDto,
} from './dto/responses.dto';
import { ObservabilityService } from './observability.service';

@ApiTags('observability')
@ApiSecurity('api-key')
@ApiError(HttpStatus.UNAUTHORIZED)
@Controller()
@UseGuards(AuthGuard)
export class ObservabilityController {
  constructor(private readonly observability: ObservabilityService) {}

  @Get('events')
  @ApiOperation({ summary: 'List events' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: EventListResponseDto })
  listEvents(
    @CurrentTenant() tenantId: string,
    @Query() query: ListEventsQueryDto,
  ): Promise<EventListResponseDto> {
    return this.observability.listEvents(tenantId, query);
  }

  @Get('events/:id/attempts')
  @ApiOperation({ summary: 'Delivery attempt history of an event' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: EventAttemptsResponseDto })
  @ApiError(HttpStatus.NOT_FOUND)
  findAttempts(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationQueryDto,
  ): Promise<EventAttemptsResponseDto> {
    return this.observability.findAttempts(tenantId, id, query);
  }

  @Get('dlq')
  @ApiOperation({ summary: 'List dead-lettered deliveries' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: DeadLetterListResponseDto })
  listDeadLetters(
    @CurrentTenant() tenantId: string,
    @Query() query: ListDeadLettersQueryDto,
  ): Promise<DeadLetterListResponseDto> {
    return this.observability.listDeadLetters(tenantId, query);
  }

  @Get('metrics/summary')
  @ApiOperation({ summary: 'Delivery metrics of the tenant' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: MetricsSummaryDto })
  summarize(
    @CurrentTenant() tenantId: string,
    @Query() query: MetricsQueryDto,
  ): Promise<MetricsSummaryDto> {
    return this.observability.summarize(tenantId, query);
  }
}
