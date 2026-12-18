import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import { AuthenticatedRequest } from '../auth/request';
import { Env } from '../config/env';
import { EndpointsService } from './endpoints.service';

/** Must run after `AuthGuard`. */
@Injectable()
export class ProtectedDemoGuard implements CanActivate {
  constructor(
    private readonly endpoints: EndpointsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.config.get('LIVE_DEMO_ENABLED', { infer: true })) {
      return true;
    }
    const { tenantId, params } = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();
    const { id } = params;
    // Guards run before pipes; malformed ids are left to `ParseUUIDPipe`.
    if (!tenantId || typeof id !== 'string' || !isUUID(id)) {
      return true;
    }
    if (await this.endpoints.isProtected(tenantId, id)) {
      throw new ForbiddenException('This demo endpoint is read-only');
    }
    return true;
  }
}
