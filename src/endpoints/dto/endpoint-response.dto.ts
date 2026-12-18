import { ApiProperty } from '@nestjs/swagger';

export class EndpointResponseDto {
  @ApiProperty({ example: '7b0c5c3e-4a1f-4f57-9f3a-2f0b7c9a1d11' })
  id!: string;

  @ApiProperty({ example: 'https://hooks.example.com/webhooks' })
  url!: string;

  @ApiProperty({ type: String, nullable: true, example: 'Order events' })
  description!: string | null;

  @ApiProperty({ example: ['order.created'] })
  eventTypes!: string[];

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiProperty({ example: false })
  isProtectedDemo!: boolean;

  @ApiProperty({ example: 10000 })
  timeoutMs!: number;

  @ApiProperty({ type: Number, nullable: true, example: 100 })
  rateLimitMax!: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 60000 })
  rateLimitWindowMs!: number | null;

  @ApiProperty({ type: Date, nullable: true, example: null })
  previousSecretExpiresAt!: Date | null;

  @ApiProperty({ example: '2026-01-15T12:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-01-15T12:00:00.000Z' })
  updatedAt!: Date;
}

export class EndpointWithSecretResponseDto extends EndpointResponseDto {
  @ApiProperty({
    example: 'whsec_<shown-once>',
    description: 'Returned only on creation and rotation.',
  })
  secret!: string;
}

export class PageMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 42 })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class EndpointListResponseDto {
  @ApiProperty({ type: [EndpointResponseDto] })
  data!: EndpointResponseDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}
