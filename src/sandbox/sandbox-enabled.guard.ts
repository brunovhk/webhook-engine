import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';

@Injectable()
export class SandboxEnabledGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(): boolean {
    const enabled =
      this.config.get('LIVE_DEMO_ENABLED', { infer: true }) ||
      this.config.get('NODE_ENV', { infer: true }) !== 'production';
    if (!enabled) {
      throw new NotFoundException();
    }
    return true;
  }
}
