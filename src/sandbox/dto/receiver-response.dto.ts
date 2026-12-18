import { ApiProperty } from '@nestjs/swagger';

export class ReceiverResponseDto {
  @ApiProperty({ example: true })
  received!: boolean;
}
