import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { DemoEnabledGuard } from './demo-enabled.guard';

describe('DemoEnabledGuard', () => {
  const guard = (enabled: boolean): DemoEnabledGuard =>
    new DemoEnabledGuard(
      new ConfigService<Env, true>({ LIVE_DEMO_ENABLED: enabled }),
    );

  it('lets requests through when the demo is on', () => {
    expect(guard(true).canActivate()).toBe(true);
  });

  it('hides the route when the demo is off', () => {
    expect(() => guard(false).canActivate()).toThrow(NotFoundException);
  });
});
