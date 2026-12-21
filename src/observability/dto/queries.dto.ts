import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  NotContains,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { EventStatus } from '../../generated/prisma/enums';

export class ListDeadLettersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: '7b0c5c3e-4a1f-4f57-9f3a-2f0b7c9a1d11' })
  @IsOptional()
  @IsUUID()
  endpointId?: string;

  @ApiPropertyOptional({ example: 'order.created' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  @NotContains('\u0000')
  eventType?: string;
}

export class ListEventsQueryDto extends ListDeadLettersQueryDto {
  @ApiPropertyOptional({
    enum: Object.values(EventStatus),
    example: 'DELIVERED',
  })
  @IsOptional()
  @IsIn(Object.values(EventStatus))
  status?: EventStatus;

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
}

export class MetricsQueryDto {
  @ApiPropertyOptional({
    example: '2026-01-01T00:00:00.000Z',
    description: 'Defaults to 24 hours before `to`',
  })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ example: '2026-01-02T00:00:00.000Z' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}
