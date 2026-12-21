import { Module } from '@nestjs/common';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { ApiKeyService } from './api-key.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { SessionService } from './session.service';

@Module({
  imports: [RateLimitModule],
  controllers: [AuthController],
  providers: [ApiKeyService, SessionService, AuthGuard],
  exports: [ApiKeyService, SessionService, AuthGuard],
})
export class AuthModule {}
