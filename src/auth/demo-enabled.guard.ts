import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';

@Injectable()
export class DemoEnabledGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(): boolean {
    if (!this.config.get('LIVE_DEMO_ENABLED', { infer: true })) {
      throw new NotFoundException();
    }
    return true;
  }
}
