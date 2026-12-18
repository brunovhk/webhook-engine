import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  InternalServerErrorException,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ReceiverResponseDto } from './dto/receiver-response.dto';
import { SlowQueryDto } from './dto/slow-query.dto';
import { SandboxEnabledGuard } from './sandbox-enabled.guard';
import { SandboxService } from './sandbox.service';
import { SignatureGuard } from './signature.guard';

@ApiTags('sandbox')
@Controller('sandbox/receiver')
@UseGuards(SandboxEnabledGuard)
export class SandboxController {
  constructor(private readonly sandbox: SandboxService) {}

  @Post('ok')
  @UseGuards(SignatureGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify the signature and accept' })
  @ApiResponse({ status: HttpStatus.OK, type: ReceiverResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED })
  ok(): ReceiverResponseDto {
    return { received: true };
  }

  @Post('flaky')
  @UseGuards(SignatureGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Fail the first attempts of each event' })
  @ApiResponse({ status: HttpStatus.OK, type: ReceiverResponseDto })
  @ApiResponse({ status: HttpStatus.INTERNAL_SERVER_ERROR })
  async flaky(
    @Headers('x-webhook-endpoint-id') endpointId: string,
    @Headers('x-webhook-id') eventId: string,
  ): Promise<ReceiverResponseDto> {
    await this.sandbox.failFirstAttempts(endpointId, eventId);
    return { received: true };
  }

  @Post('always-fail')
  @ApiOperation({ summary: 'Always respond 500' })
  @ApiResponse({ status: HttpStatus.INTERNAL_SERVER_ERROR })
  alwaysFail(): never {
    throw new InternalServerErrorException('Simulated permanent failure');
  }

  @Post('slow')
  @UseGuards(SignatureGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Respond after a delay' })
  @ApiResponse({ status: HttpStatus.OK, type: ReceiverResponseDto })
  async slow(@Query() query: SlowQueryDto): Promise<ReceiverResponseDto> {
    await this.sandbox.delay(query.delayMs);
    return { received: true };
  }
}
