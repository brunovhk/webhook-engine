import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { SandboxEnabledGuard } from './sandbox-enabled.guard';

describe('SandboxEnabledGuard', () => {
  const guard = (
    nodeEnv: Env['NODE_ENV'],
    liveDemo: boolean,
  ): SandboxEnabledGuard =>
    new SandboxEnabledGuard(
      new ConfigService<Env, true>({
        NODE_ENV: nodeEnv,
        LIVE_DEMO_ENABLED: liveDemo,
      }),
    );

  it.each([
    ['development', false],
    ['test', false],
    ['production', true],
  ] as const)('is open in %s with live demo %s', (nodeEnv, liveDemo) => {
    expect(guard(nodeEnv, liveDemo).canActivate()).toBe(true);
  });

  it('is hidden in production without the live demo', () => {
    expect(() => guard('production', false).canActivate()).toThrow(
      NotFoundException,
    );
  });
});
