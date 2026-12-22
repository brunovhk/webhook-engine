import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { CreateEndpointDto } from './dto/create-endpoint.dto';
import {
  EndpointListResponseDto,
  EndpointResponseDto,
  EndpointWithSecretResponseDto,
} from './dto/endpoint-response.dto';
import { ListEndpointsQueryDto } from './dto/list-endpoints-query.dto';
import { RotateSecretDto } from './dto/rotate-secret.dto';
import { UpdateEndpointDto } from './dto/update-endpoint.dto';
import { EndpointsService } from './endpoints.service';
import { ProtectedDemoGuard } from './protected-demo.guard';

@ApiTags('endpoints')
@ApiSecurity('api-key')
@ApiError(HttpStatus.UNAUTHORIZED)
@Controller('endpoints')
@UseGuards(AuthGuard)
export class EndpointsController {
  constructor(private readonly endpoints: EndpointsService) {}

  @Post()
  @ApiOperation({ summary: 'Register a webhook endpoint' })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: EndpointWithSecretResponseDto,
  })
  @ApiError(HttpStatus.BAD_REQUEST)
  create(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateEndpointDto,
  ): Promise<EndpointWithSecretResponseDto> {
    return this.endpoints.create(tenantId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List webhook endpoints' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: EndpointListResponseDto })
  findAll(
    @CurrentTenant() tenantId: string,
    @Query() query: ListEndpointsQueryDto,
  ): Promise<EndpointListResponseDto> {
    return this.endpoints.findAll(tenantId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a webhook endpoint' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: EndpointResponseDto })
  @ApiError(HttpStatus.NOT_FOUND)
  findOne(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EndpointResponseDto> {
    return this.endpoints.findOne(tenantId, id);
  }

  @Patch(':id')
  @UseGuards(ProtectedDemoGuard)
  @ApiOperation({ summary: 'Update a webhook endpoint' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: EndpointResponseDto })
  @ApiError(HttpStatus.FORBIDDEN)
  @ApiError(HttpStatus.NOT_FOUND)
  update(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEndpointDto,
  ): Promise<EndpointResponseDto> {
    return this.endpoints.update(tenantId, id, dto);
  }

  @Delete(':id')
  @UseGuards(ProtectedDemoGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an endpoint, keeping its history' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.NO_CONTENT })
  @ApiError(HttpStatus.FORBIDDEN)
  @ApiError(HttpStatus.NOT_FOUND)
  remove(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.endpoints.remove(tenantId, id);
  }

  @Post(':id/rotate-secret')
  @UseGuards(ProtectedDemoGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate the signing secret' })
  @ApiError(HttpStatus.BAD_REQUEST)
  @ApiResponse({ status: HttpStatus.OK, type: EndpointWithSecretResponseDto })
  @ApiError(HttpStatus.FORBIDDEN)
  @ApiError(HttpStatus.NOT_FOUND)
  @ApiError(HttpStatus.CONFLICT)
  rotateSecret(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RotateSecretDto,
  ): Promise<EndpointWithSecretResponseDto> {
    return this.endpoints.rotateSecret(tenantId, id, dto.gracePeriodSeconds);
  }
}
