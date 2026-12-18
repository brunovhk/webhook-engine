import { Module } from '@nestjs/common';
import { DemoSessionRateLimitGuard } from './demo-session-rate-limit.guard';
import { IngestRateLimitGuard } from './ingest-rate-limit.guard';
import { RateLimiterService } from './rate-limiter.service';
import { ReplayRateLimitGuard } from './replay-rate-limit.guard';

@Module({
  providers: [
    RateLimiterService,
    IngestRateLimitGuard,
    DemoSessionRateLimitGuard,
    ReplayRateLimitGuard,
  ],
  exports: [
    RateLimiterService,
    IngestRateLimitGuard,
    DemoSessionRateLimitGuard,
    ReplayRateLimitGuard,
  ],
})
export class RateLimitModule {}
