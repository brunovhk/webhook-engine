// Import first: configuration is read when `AppModule` is loaded.
process.env['LIVE_DEMO_ENABLED'] = 'true';
process.env['SANDBOX_BASE_URL'] = 'http://localhost:3000';
process.env['CORS_ORIGINS'] = 'http://localhost:5173';
// Keeps rate limit counters from carrying over between runs.
process.env['QUEUE_PREFIX'] = `e2e-demo-${process.pid}-${Date.now()}`;
