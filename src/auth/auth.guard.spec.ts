import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { ApiKeyService } from './api-key.service';
import { AuthGuard } from './auth.guard';
import { AuthenticatedRequest } from './request';
import { SessionService } from './session.service';

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

const origin = 'http://localhost:5173';

describe('AuthGuard', () => {
  const authenticate = jest.fn<Promise<string | null>, [string]>();
  const findTenantId = jest.fn<Promise<string | null>, [string]>();

  const createGuard = (demo: boolean): AuthGuard =>
    new AuthGuard(
      { authenticate } as unknown as ApiKeyService,
      { findTenantId } as unknown as SessionService,
      new ConfigService<Env, true>({
        LIVE_DEMO_ENABLED: demo,
        CORS_ORIGINS: [origin],
      }),
    );

  const createRequest = (
    method: string,
    headers: Record<string, string>,
    cookie?: string,
  ): AuthenticatedRequest =>
    ({
      method,
      headers,
      signedCookies: cookie ? { demo_session: cookie } : {},
    }) as unknown as AuthenticatedRequest;

  const contextFor = (request: AuthenticatedRequest): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();
    authenticate.mockResolvedValue(null);
    findTenantId.mockResolvedValue('demo-tenant');
  });

  it('accepts a valid API key', async () => {
    authenticate.mockResolvedValue('tenant-1');
    const request = createRequest('POST', { 'x-api-key': 'key' });

    await expect(
      createGuard(false).canActivate(contextFor(request)),
    ).resolves.toBe(true);
    expect(request.tenantId).toBe('tenant-1');
  });

  it('does not fall back to the cookie when the API key is invalid', async () => {
    const request = createRequest('GET', { 'x-api-key': 'bad' }, 'session');

    await expect(
      createGuard(true).canActivate(contextFor(request)),
    ).rejects.toThrow(UnauthorizedException);
    expect(findTenantId).not.toHaveBeenCalled();
  });

  it('ignores the session cookie when the demo is disabled', async () => {
    const request = createRequest('GET', {}, 'session');

    await expect(
      createGuard(false).canActivate(contextFor(request)),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('accepts a cookie mutation from an allowed origin', async () => {
    const request = createRequest('POST', { origin }, 'session');

    await expect(
      createGuard(true).canActivate(contextFor(request)),
    ).resolves.toBe(true);
  });

  it.each<Record<string, string>>([{}, { origin: 'https://evil.example.com' }])(
    'rejects a cookie mutation with headers %j',
    async (headers) => {
      const request = createRequest('DELETE', headers, 'session');

      await expect(
        createGuard(true).canActivate(contextFor(request)),
      ).rejects.toThrow(ForbiddenException);
    },
  );
});
