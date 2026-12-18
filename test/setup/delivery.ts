// Import first: an isolated queue and fast retries for delivery tests.
process.env['LIVE_DEMO_ENABLED'] = 'false';
process.env['QUEUE_PREFIX'] = `e2e-${process.pid}-${Date.now()}`;
process.env['DELIVERY_MAX_ATTEMPTS'] = '3';
process.env['DELIVERY_BACKOFF_BASE_MS'] = '20';
process.env['WORKER_CONCURRENCY'] = '40';
