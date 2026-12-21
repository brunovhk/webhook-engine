import { applyDecorators } from '@nestjs/common';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsInt,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export { OptionalButNotNull } from '../../common/dto/validators';

export const IsEventTypeList = (): PropertyDecorator =>
  applyDecorators(
    IsArray(),
    ArrayNotEmpty(),
    ArrayMaxSize(50),
    ArrayUnique(),
    MaxLength(128, { each: true }),
    Matches(/^(\*|[a-z0-9_-]+(\.[a-z0-9_-]+)*)$/, {
      each: true,
      message: 'each event type must be "*" or look like "order.created"',
    }),
  );

export const IsIntBetween = (min: number, max: number): PropertyDecorator =>
  applyDecorators(IsInt(), Min(min), Max(max));
