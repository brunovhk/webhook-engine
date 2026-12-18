import { ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';
import { SESSION_COOKIE } from './session.service';

export type AuthenticatedRequest = Request & { tenantId?: string };

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function readSessionCookie(request: Request): string | undefined {
  const cookies = request.signedCookies as Record<string, unknown> | undefined;
  const value = cookies?.[SESSION_COOKIE];
  return typeof value === 'string' ? value : undefined;
}

/** CSRF defence for cookie-authenticated mutations. */
export function assertTrustedOrigin(
  request: Request,
  allowedOrigins: readonly string[],
): void {
  if (SAFE_METHODS.has(request.method)) {
    return;
  }
  const { origin } = request.headers;
  if (!origin || !allowedOrigins.includes(origin)) {
    throw new ForbiddenException('Request origin is not allowed');
  }
}
