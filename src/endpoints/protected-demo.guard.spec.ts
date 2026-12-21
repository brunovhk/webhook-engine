import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { EndpointsService } from './endpoints.service';
import { ProtectedDemoGuard } from './protected-demo.guard';

jest.mock('./endpoints.service', () => ({
  EndpointsService: class EndpointsService {},
}));

const id = '7b0c5c3e-4a1f-4f57-9f3a-2f0b7c9a1d11';

describe('ProtectedDemoGuard', () => {
  const isProtected = jest.fn<Promise<boolean>, [string, string]>();
  const guard = (liveDemo: boolean): ProtectedDemoGuard =>
    new ProtectedDemoGuard(
      { isProtected } as unknown as EndpointsService,
      new ConfigService<Env, true>({ LIVE_DEMO_ENABLED: liveDemo }),
    );
  const context = (request: object): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();
    isProtected.mockResolvedValue(false);
  });

  it('does nothing outside the live demo', async () => {
    await expect(
      guard(false).canActivate(context({ tenantId: 't', params: { id } })),
    ).resolves.toBe(true);
    expect(isProtected).not.toHaveBeenCalled();
  });

  it('blocks changes to a protected demo endpoint', async () => {
    isProtected.mockResolvedValue(true);

    await expect(
      guard(true).canActivate(context({ tenantId: 't', params: { id } })),
    ).rejects.toThrow(ForbiddenException);
    expect(isProtected).toHaveBeenCalledWith('t', id);
  });

  it('lets changes to other endpoints through', async () => {
    await expect(
      guard(true).canActivate(context({ tenantId: 't', params: { id } })),
    ).resolves.toBe(true);
  });

  it.each([
    ['a malformed id', { tenantId: 't', params: { id: 'nope' } }],
    ['no id', { tenantId: 't', params: {} }],
    ['no tenant', { params: { id } }],
  ])('leaves %s to the validation pipes', async (_name, request) => {
    await expect(guard(true).canActivate(context(request))).resolves.toBe(true);
    expect(isProtected).not.toHaveBeenCalled();
  });
});
