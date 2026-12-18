import { ValidateIf } from 'class-validator';

/** Unlike `@IsOptional()`, an explicit `null` is still validated (rejected). */
export const OptionalButNotNull = (): PropertyDecorator =>
  ValidateIf((_, value) => value !== undefined);
