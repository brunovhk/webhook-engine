import { ApiProperty } from '@nestjs/swagger';
import { EventStatus } from '../../generated/prisma/enums';

export class EventResponseDto {
  @ApiProperty({ example: '0e8f7a52-9b0a-4d6a-9c1b-3a8c1f2d7e44' })
  id!: string;

  @ApiProperty({ enum: Object.values(EventStatus), example: 'PENDING' })
  status!: EventStatus;

  @ApiProperty({ example: 2, description: 'Endpoints the event fans out to' })
  deliveries!: number;
}
