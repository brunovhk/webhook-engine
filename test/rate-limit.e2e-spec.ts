import './setup/rate-limit';
import { INestApplication } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import request from 'supertest';
import { App } from 'supertest/types';
import { ApiKeyService } from '../src/auth/api-key.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RateLimiterService } from '../src/rate-limit/rate-limiter.service';
import { createTestApp } from './setup/app';

describe('Rate limiting (e2e)', () => {
  let app: INestApplication<App>;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app
      .get(PrismaService)
      .tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await app.close();
  });

  it('allows up to the limit, rejects the excess and then resets', async () => {
    const limiter = app.get(RateLimiterService, { strict: false });
    const consume = (): Promise<number> => limiter.consume('window', 2, 300);

    await expect(consume()).resolves.toBe(0);
    await expect(consume()).resolves.toBe(0);
    const retryAfter = await consume();
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(300);

    await sleep(retryAfter + 20);
    await expect(consume()).resolves.toBe(0);
  });

  it('never admits more than the limit under concurrency', async () => {
    const limiter = app.get(RateLimiterService, { strict: false });

    const results = await Promise.all(
      Array.from({ length: 50 }, () => limiter.consume('burst', 10, 60_000)),
    );

    expect(results.filter((wait) => wait === 0)).toHaveLength(10);
  });

  it('limits ingestion per tenant', async () => {
    const keys = app.get(ApiKeyService);
    const tenants = await Promise.all(
      ['a', 'b'].map((name) => keys.createTenantWithKey(`e2e-limit-${name}`)),
    );
    tenantIds.push(...tenants.map((t) => t.tenantId));
    const [first, second] = tenants.map((t) => t.apiKey);
    const publish = (key = ''): request.Test =>
      request(app.getHttpServer())
        .post('/events')
        .set('X-API-Key', key)
        .send({ eventType: 'order.created', payload: {} });

    for (let i = 0; i < 3; i += 1) {
      await publish(first).expect(202);
    }
    const limited = await publish(first).expect(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    await publish(second).expect(202);
  });

  it('limits demo sessions per client address', async () => {
    const login = (): request.Test =>
      request(app.getHttpServer()).post('/auth/demo-session');

    await login().expect(201);
    await login().expect(201);
    await login().set('X-Forwarded-For', '203.0.113.9').expect(429);
  });
});
