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
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ReceiverResponseDto } from './dto/receiver-response.dto';
import { SlowQueryDto } from './dto/slow-query.dto';
import { ApiError } from '../common/api-error';
import { SandboxEnabledGuard } from './sandbox-enabled.guard';
import { SandboxService } from './sandbox.service';
import { SignatureGuard } from './signature.guard';

@ApiTags('sandbox')
@Controller('sandbox/receiver')
@UseGuards(SandboxEnabledGuard, SignatureGuard)
@ApiHeader({
  name: 'X-Webhook-Signature',
  description: 'Signature over the raw body: `t=<unix seconds>,v1=<hex HMAC>`',
  example:
    't=1767225600,v1=5257a869e7ecebeda32affa62cdca3fa51cad7e77a0e56ff536d0ce8e108d8bd',
})
@ApiHeader({
  name: 'X-Webhook-Endpoint-Id',
  description: 'The endpoint whose secret signed the request',
  example: '7b0c5c3e-4a1f-4f57-9f3a-2f0b7c9a1d11',
})
@ApiError(HttpStatus.UNAUTHORIZED, 'Missing or invalid signature')
export class SandboxController {
  constructor(private readonly sandbox: SandboxService) {}

  @Post('ok')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify the signature and accept' })
  @ApiResponse({ status: HttpStatus.OK, type: ReceiverResponseDto })
  ok(): ReceiverResponseDto {
    return { received: true };
  }

  @Post('flaky')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Fail the first attempts of each event' })
  @ApiResponse({ status: HttpStatus.OK, type: ReceiverResponseDto })
  @ApiError(HttpStatus.INTERNAL_SERVER_ERROR)
  async flaky(
    @Headers('x-webhook-endpoint-id') endpointId: string,
    @Headers('x-webhook-id') eventId: string,
  ): Promise<ReceiverResponseDto> {
    await this.sandbox.failFirstAttempts(endpointId, eventId);
    return { received: true };
  }

  @Post('always-fail')
  @ApiOperation({ summary: 'Always respond 500' })
  @ApiError(HttpStatus.INTERNAL_SERVER_ERROR)
  alwaysFail(): never {
    throw new InternalServerErrorException('Simulated permanent failure');
  }

  @Post('slow')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Respond after a delay' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: ReceiverResponseDto })
  async slow(@Query() query: SlowQueryDto): Promise<ReceiverResponseDto> {
    await this.sandbox.delay(query.delayMs);
    return { received: true };
  }
}
