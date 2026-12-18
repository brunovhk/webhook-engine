import { ApiProperty } from '@nestjs/swagger';

export class DemoSessionResponseDto {
  @ApiProperty({
    example: 3600,
    description: 'Session lifetime in seconds. The session is in the cookie.',
  })
  expiresInSeconds!: number;
}
