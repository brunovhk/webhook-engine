import { ApiProperty } from '@nestjs/swagger';

export type DependencyStatus = 'up' | 'down';

export class HealthChecksDto {
  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  postgres!: DependencyStatus;

  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  redis!: DependencyStatus;
}

export class HealthResponseDto {
  @ApiProperty({ enum: ['ok', 'error'], example: 'ok' })
  status!: 'ok' | 'error';

  @ApiProperty({ type: HealthChecksDto })
  checks!: HealthChecksDto;
}
