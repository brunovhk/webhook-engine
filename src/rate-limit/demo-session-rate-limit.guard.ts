import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { Env } from '../config/env';
import { clientKey } from './client-key';
import { enforcePerMinute } from './enforce-rate-limit';
import { RateLimiterService } from './rate-limiter.service';

@Injectable()
export class DemoSessionRateLimitGuard implements CanActivate {
  constructor(
    private readonly limiter: RateLimiterService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    await enforcePerMinute(
      this.limiter,
      http.getResponse<Response>(),
      `demo-session:${clientKey(http.getRequest<Request>().ip)}`,
      this.config.get('DEMO_SESSION_RATE_LIMIT_PER_MINUTE', { infer: true }),
    );
    return true;
  }
}
