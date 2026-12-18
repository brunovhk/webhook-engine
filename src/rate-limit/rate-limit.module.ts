import { Module } from '@nestjs/common';
import { DemoSessionRateLimitGuard } from './demo-session-rate-limit.guard';
import { IngestRateLimitGuard } from './ingest-rate-limit.guard';
import { RateLimiterService } from './rate-limiter.service';

@Module({
  providers: [
    RateLimiterService,
    IngestRateLimitGuard,
    DemoSessionRateLimitGuard,
  ],
  exports: [
    RateLimiterService,
    IngestRateLimitGuard,
    DemoSessionRateLimitGuard,
  ],
})
export class RateLimitModule {}
