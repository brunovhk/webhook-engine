import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIntBetween, OptionalButNotNull } from './validators';

export const DEFAULT_GRACE_PERIOD_SECONDS = 86_400;

export class RotateSecretDto {
  @ApiPropertyOptional({
    example: DEFAULT_GRACE_PERIOD_SECONDS,
    default: DEFAULT_GRACE_PERIOD_SECONDS,
    description: 'How long the previous secret keeps signing. 0 revokes it.',
  })
  @OptionalButNotNull()
  @IsIntBetween(0, 604_800)
  gracePeriodSeconds?: number;
}
