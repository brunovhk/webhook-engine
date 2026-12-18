import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { ApiKeyService } from './api-key.service';
import {
  assertTrustedOrigin,
  AuthenticatedRequest,
  readSessionCookie,
} from './request';
import { SessionService } from './session.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly apiKeys: ApiKeyService,
    private readonly sessions: SessionService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const tenantId = await this.resolveTenant(request);
    if (!tenantId) {
      throw new UnauthorizedException('Missing or invalid credentials');
    }
    request.tenantId = tenantId;
    return true;
  }

  private async resolveTenant(
    request: AuthenticatedRequest,
  ): Promise<string | null> {
    // A presented API key is authoritative: never fall back to the cookie.
    const apiKey = request.headers['x-api-key'];
    if (apiKey !== undefined) {
      return typeof apiKey === 'string'
        ? this.apiKeys.authenticate(apiKey)
        : null;
    }

    if (!this.config.get('LIVE_DEMO_ENABLED', { infer: true })) {
      return null;
    }
    const sessionId = readSessionCookie(request);
    if (!sessionId) {
      return null;
    }
    const tenantId = await this.sessions.findTenantId(sessionId);
    if (tenantId) {
      assertTrustedOrigin(
        request,
        this.config.get('CORS_ORIGINS', { infer: true }),
      );
    }
    return tenantId;
  }
}
