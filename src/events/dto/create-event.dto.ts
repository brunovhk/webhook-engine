import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsObject, Matches, MaxLength } from 'class-validator';

export class CreateEventDto {
  @ApiProperty({ example: 'order.created' })
  @MaxLength(128)
  @Matches(/^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/, {
    message: 'eventType must look like "order.created"',
  })
  eventType!: string;

  @ApiProperty({ example: { orderId: 'ord_123', total: 4200 } })
  @IsObject()
  // Keep the JSON exactly as received instead of letting it be transformed.
  @Transform(({ obj }: { obj: { payload?: unknown } }) => obj.payload)
  payload!: Record<string, unknown>;
}
