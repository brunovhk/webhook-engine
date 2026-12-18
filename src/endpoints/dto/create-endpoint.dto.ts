import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  IsEventTypeList,
  IsIntBetween,
  OptionalButNotNull,
} from './validators';

export class CreateEndpointDto {
  @ApiProperty({ example: 'https://hooks.example.com/webhooks' })
  @IsString()
  @MaxLength(2048)
  url!: string;

  @ApiPropertyOptional({ example: 'Order notifications', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiProperty({ example: ['order.created', 'payment.failed'] })
  @IsEventTypeList()
  eventTypes!: string[];

  @ApiPropertyOptional({ example: true, default: true })
  @OptionalButNotNull()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 10000, default: 10000 })
  @OptionalButNotNull()
  @IsIntBetween(1000, 30000)
  timeoutMs?: number;

  @ApiPropertyOptional({ example: 100, nullable: true })
  @IsOptional()
  @IsIntBetween(1, 100000)
  rateLimitMax?: number | null;

  @ApiPropertyOptional({ example: 60000, nullable: true })
  @IsOptional()
  @IsIntBetween(1000, 3600000)
  rateLimitWindowMs?: number | null;
}
