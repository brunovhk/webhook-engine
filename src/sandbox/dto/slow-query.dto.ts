import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class SlowQueryDto {
  @ApiPropertyOptional({ example: 15000, default: 15000 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(35000)
  delayMs: number = 15000;
}
