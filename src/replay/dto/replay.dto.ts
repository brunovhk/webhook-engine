import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const DEFAULT_REPLAY_LIMIT = 100;
export const MAX_REPLAY_LIMIT = 500;

export class ReplayEventDto {
  @ApiPropertyOptional({ example: '7b0c5c3e-4a1f-4f57-9f3a-2f0b7c9a1d11' })
  @IsOptional()
  @IsUUID()
  endpointId?: string;
}

export class ReplayDeadLettersDto extends ReplayEventDto {
  @ApiPropertyOptional({ example: 'order.created' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  eventType?: string;

  @ApiPropertyOptional({ example: '2026-01-01T00:00:00.000Z' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ example: '2026-01-31T23:59:59.000Z' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  @ApiPropertyOptional({
    example: DEFAULT_REPLAY_LIMIT,
    default: DEFAULT_REPLAY_LIMIT,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_REPLAY_LIMIT)
  limit?: number;
}

export class ReplayResultDto {
  @ApiProperty({ example: 3, description: 'Deliveries queued again' })
  replayed!: number;

  @ApiProperty({
    example: 0,
    description: 'Left alone because the endpoint is disabled or deleted',
  })
  skipped!: number;

  @ApiProperty({ example: 0, description: 'Still eligible, beyond the limit' })
  remaining!: number;
}
