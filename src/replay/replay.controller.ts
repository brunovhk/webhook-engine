import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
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
import { ReplayRateLimitGuard } from '../rate-limit/replay-rate-limit.guard';
import {
  ReplayDeadLettersDto,
  ReplayEventDto,
  ReplayResultDto,
} from './dto/replay.dto';
import { ReplayService } from './replay.service';

@ApiTags('replay')
@ApiSecurity('api-key')
@ApiError(HttpStatus.UNAUTHORIZED)
@Controller()
@UseGuards(AuthGuard)
export class ReplayController {
  constructor(private readonly replays: ReplayService) {}

  @Post('events/:id/replay')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ReplayRateLimitGuard)
  @ApiError(HttpStatus.TOO_MANY_REQUESTS)
  @ApiOperation({ summary: 'Replay the failed deliveries of an event' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.ACCEPTED, type: ReplayResultDto })
  @ApiError(HttpStatus.NOT_FOUND)
  replayEvent(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplayEventDto,
  ): Promise<ReplayResultDto> {
    return this.replays.replayEvent(tenantId, id, dto);
  }

  @Post('dlq/replay')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ReplayRateLimitGuard)
  @ApiError(HttpStatus.TOO_MANY_REQUESTS)
  @ApiOperation({ summary: 'Replay dead-lettered deliveries in bulk' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.ACCEPTED, type: ReplayResultDto })
  replayDeadLetters(
    @CurrentTenant() tenantId: string,
    @Body() dto: ReplayDeadLettersDto,
  ): Promise<ReplayResultDto> {
    return this.replays.replayDeadLetters(tenantId, dto);
  }
}
