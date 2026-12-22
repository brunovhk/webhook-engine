import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ErrorResponseDto } from './dto/error-response.dto';

const DESCRIPTIONS: Partial<Record<HttpStatus, string>> = {
  [HttpStatus.BAD_REQUEST]: 'The request is invalid',
  [HttpStatus.UNAUTHORIZED]: 'Missing, unknown or revoked API key',
  [HttpStatus.FORBIDDEN]:
    'Not allowed, for instance on a protected demo endpoint',
  [HttpStatus.NOT_FOUND]: 'The resource does not exist',
  [HttpStatus.CONFLICT]: 'The request conflicts with the current state',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Rate limit exceeded',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Unexpected failure',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'A dependency is unreachable',
};

/** Documents an error response with the shared error body. */
export function ApiError(
  status: HttpStatus,
  description?: string,
): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiResponse({
      status,
      description: description ?? DESCRIPTIONS[status] ?? 'Error',
      type: ErrorResponseDto,
      ...(status === HttpStatus.TOO_MANY_REQUESTS && {
        headers: {
          'Retry-After': {
            description: 'Seconds to wait before trying again',
            schema: { type: 'integer', example: 30 },
          },
        },
      }),
    }),
  );
}
