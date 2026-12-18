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
  ValidateIf,
} from 'class-validator';

/** Unlike `@IsOptional()`, an explicit `null` is still validated (rejected). */
export const OptionalButNotNull = (): PropertyDecorator =>
  ValidateIf((_, value) => value !== undefined);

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
