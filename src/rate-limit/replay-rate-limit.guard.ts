import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { Env } from '../config/env';
import { enforcePerMinute } from './enforce-rate-limit';
import { RateLimiterService } from './rate-limiter.service';

/** Per-tenant limit on the replay routes. Must run after `AuthGuard`. */
@Injectable()
export class ReplayRateLimitGuard implements CanActivate {
  constructor(
    private readonly limiter: RateLimiterService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const { tenantId } = http.getRequest<Request & { tenantId?: string }>();
    await enforcePerMinute(
      this.limiter,
      http.getResponse<Response>(),
      `replay:${tenantId}`,
      this.config.get('REPLAY_RATE_LIMIT_PER_MINUTE', { infer: true }),
    );
    return true;
  }
}
