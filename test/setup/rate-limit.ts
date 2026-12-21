// Import first: tiny limits and isolated counters.
process.env['LIVE_DEMO_ENABLED'] = 'true';
process.env['SANDBOX_BASE_URL'] = 'http://localhost:3000';
process.env['QUEUE_PREFIX'] = `e2e-limit-${process.pid}-${Date.now()}`;
process.env['INGEST_RATE_LIMIT_PER_MINUTE'] = '3';
process.env['DEMO_SESSION_RATE_LIMIT_PER_MINUTE'] = '2';
process.env['REPLAY_RATE_LIMIT_PER_MINUTE'] = '2';
