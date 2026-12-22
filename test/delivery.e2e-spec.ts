import './setup/delivery';
import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication, INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import request from 'supertest';
import { App } from 'supertest/types';
import { ApiKeyService } from '../src/auth/api-key.service';
import {
  DEAD_LETTER_QUEUE,
  DELIVERY_QUEUE,
  DeliveryQueue,
} from '../src/delivery/delivery.queue';
import { DeliveryService } from '../src/delivery/delivery.service';
import { DeliveryReconciler } from '../src/delivery/delivery.reconciler';
import { Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { SecretCipher } from '../src/signing/secret-cipher.service';
import { SignatureService } from '../src/signing/signature.service';
import { WorkerModule } from '../src/worker.module';
import { createTestApp } from './setup/app';

type SettledEvent = Prisma.WebhookEventGetPayload<{
  include: { deliveries: { include: { attempts: true } } };
}>;

interface Delivered {
  event: SettledEvent;
  delivery: SettledEvent['deliveries'][number];
  endpoint: { id: string; secret: string };
}

interface Received {
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
}

describe('Event delivery (e2e)', () => {
  let app: INestApplication<App>;
  let worker: INestApplicationContext;
  let prisma: PrismaService;
  let receiver: Server;
  let receiverUrl: string;
  let appUrl: string;
  const received: Received[] = [];
  let toggleStatus = 500;
  const tenantIds: string[] = [];

  const http = (): ReturnType<typeof request> => request(app.getHttpServer());

  const createTenant = async (): Promise<string> => {
    const { tenantId, apiKey } = await app
      .get(ApiKeyService)
      .createTenantWithKey('e2e-delivery');
    tenantIds.push(tenantId);
    return apiKey;
  };

  const createEndpoint = async (
    apiKey: string,
    url: string,
    extra: object = {},
  ): Promise<{ id: string; secret: string }> => {
    const response = await http()
      .post('/endpoints')
      .set('X-API-Key', apiKey)
      .send({ url, eventTypes: ['order.created'], ...extra })
      .expect(201);
    return response.body as { id: string; secret: string };
  };

  const publish = (apiKey: string, idempotencyKey?: string): request.Test => {
    const call = http().post('/events').set('X-API-Key', apiKey);
    if (idempotencyKey) {
      void call.set('Idempotency-Key', idempotencyKey);
    }
    return call.send({ eventType: 'order.created', payload: { orderId: 1 } });
  };

  const settled = async (eventId: string): Promise<SettledEvent> => {
    for (let i = 0; i < 200; i += 1) {
      const event = await prisma.webhookEvent.findUniqueOrThrow({
        where: { id: eventId },
        include: {
          deliveries: {
            include: { attempts: { orderBy: { attemptNumber: 'asc' } } },
          },
        },
      });
      if (!['PENDING', 'PROCESSING'].includes(event.status)) {
        return event;
      }
      await sleep(50);
    }
    throw new Error(`Event ${eventId} did not settle`);
  };

  const deliverTo = async (
    path: string,
    extra: object = {},
  ): Promise<Delivered> => {
    const apiKey = await createTenant();
    const endpoint = await createEndpoint(apiKey, path, extra);
    const response = await publish(apiKey).expect(202);
    const { id } = response.body as { id: string };
    const event = await settled(id);
    const [delivery] = event.deliveries;
    if (!delivery) {
      throw new Error('No delivery was created');
    }
    return { event, delivery, endpoint };
  };

  beforeAll(async () => {
    receiver = createServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => {
        const path = incoming.url ?? '';
        received.push({
          path,
          headers: incoming.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
        if (path === '/slow') {
          return;
        }
        const status =
          path === '/toggle' ? toggleStatus : Number(path.slice(1)) || 200;
        response.writeHead(status).end('done');
      });
    });
    await new Promise<void>((resolve) => receiver.listen(0, resolve));
    receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;

    app = await createTestApp();
    await app.listen(0);
    appUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
    prisma = app.get(PrismaService);

    const moduleRef = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();
    worker = await moduleRef.init();
  });

  afterAll(async () => {
    const queues = [DELIVERY_QUEUE, DEAD_LETTER_QUEUE].map((name) =>
      app.get<Queue>(getQueueToken(name)),
    );
    await worker.close();
    for (const queue of queues) {
      await queue.obliterate({ force: true });
    }
    await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await app.close();
    receiver.closeAllConnections();
    receiver.close();
  });

  it('delivers a signed envelope and records the attempt', async () => {
    const { event, delivery, endpoint } = await deliverTo(`${receiverUrl}/200`);

    expect(event.status).toBe('DELIVERED');
    expect(delivery.attempts).toMatchObject([
      { status: 'SUCCESS', httpStatusCode: 200, responseBodySnippet: 'done' },
    ]);
    expect(delivery.attempts[0]?.latencyMs).toEqual(expect.any(Number));

    const delivered = received.find(
      ({ headers }) => headers['x-webhook-id'] === event.id,
    );
    expect(JSON.parse(delivered?.body ?? '{}')).toMatchObject({
      id: event.id,
      type: 'order.created',
      data: { orderId: 1 },
    });
    expect(
      new SignatureService().verify({
        payload: delivered?.body ?? '',
        header: String(delivered?.headers['x-webhook-signature']),
        secret: endpoint.secret,
        nowSeconds: Math.floor(Date.now() / 1000),
      }),
    ).toBe(true);
  });

  it('retries a 500 and then dead-letters it', async () => {
    const { event, delivery } = await deliverTo(`${receiverUrl}/500`);

    expect(event.status).toBe('FAILED');
    expect(delivery).toMatchObject({
      status: 'DEAD_LETTERED',
      attemptCount: 3,
      lastError: 'HTTP 500',
    });
    expect(delivery.attempts.map((a) => a.attemptNumber)).toEqual([1, 2, 3]);
    await sleep(100);
    const dlq = app.get<Queue>(getQueueToken(DEAD_LETTER_QUEUE));
    await expect(dlq.getJob(delivery.id)).resolves.toBeDefined();
  });

  it('does not retry a 400', async () => {
    const { delivery } = await deliverTo(`${receiverUrl}/400`);

    expect(delivery).toMatchObject({
      status: 'DEAD_LETTERED',
      attemptCount: 1,
    });
  });

  it('records timeouts', async () => {
    const { delivery } = await deliverTo(`${receiverUrl}/slow`, {
      timeoutMs: 1000,
    });

    expect(delivery.attempts).toHaveLength(3);
    expect(delivery.attempts[0]?.errorMessage).toBe('Timed out after 1000ms');
  }, 20_000);

  it('reports a partial failure across endpoints', async () => {
    const apiKey = await createTenant();
    await createEndpoint(apiKey, `${receiverUrl}/200`);
    await createEndpoint(apiKey, `${receiverUrl}/404`);
    const { id } = (await publish(apiKey).expect(202)).body as { id: string };

    expect((await settled(id)).status).toBe('PARTIALLY_FAILED');
  });

  it('works with the built-in sandbox receivers', async () => {
    const ok = await deliverTo(`${appUrl}/sandbox/receiver/ok`);
    expect(ok.delivery).toMatchObject({ status: 'SUCCESS', attemptCount: 1 });

    const flaky = await deliverTo(`${appUrl}/sandbox/receiver/flaky`);
    expect(flaky.delivery).toMatchObject({
      status: 'SUCCESS',
      attemptCount: 3,
    });

    const failing = await deliverTo(`${appUrl}/sandbox/receiver/always-fail`);
    expect(failing.delivery.status).toBe('DEAD_LETTERED');

    const slow = await deliverTo(`${appUrl}/sandbox/receiver/slow?delayMs=50`);
    expect(slow.delivery.status).toBe('SUCCESS');

    for (const name of ['ok', 'flaky', 'always-fail', 'slow']) {
      await http().post(`/sandbox/receiver/${name}`).send({}).expect(401);
    }
  });

  it('deduplicates concurrent requests with one idempotency key', async () => {
    const apiKey = await createTenant();
    await createEndpoint(apiKey, `${receiverUrl}/200`);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => publish(apiKey, 'order-1')),
    );

    expect(responses.map((r) => r.status).sort()).toEqual([
      200, 200, 200, 200, 202,
    ]);
    const ids = new Set(responses.map((r) => (r.body as { id: string }).id));
    expect(ids.size).toBe(1);
    const [id = ''] = ids;
    expect((await settled(id)).deliveries).toHaveLength(1);

    await publish(apiKey, 'order-1')
      .send({ eventType: 'order.paid' })
      .expect(409);
  });

  it('keeps tenants apart and validates input', async () => {
    const first = await createTenant();
    await createEndpoint(first, `${receiverUrl}/200`);
    const second = await createTenant();

    const response = await publish(second).expect(202);
    expect(response.body).toMatchObject({
      deliveries: 0,
      status: 'DELIVERED',
    });

    const post = (body: object): request.Test =>
      http().post('/events').set('X-API-Key', first).send(body);
    await post({ eventType: '*', payload: {} }).expect(400);
    await post({ eventType: 'a', payload: [] }).expect(400);
    await post({ eventType: 'a', payload: { v: '\u0000' } }).expect(400);
    await publish(first, 'k'.repeat(256)).expect(400);
    await http().post('/events').send({}).expect(401);
  });

  // Holding the event row simulates a slow database: every concurrent delivery
  // then needs its own connection while it waits to record the result.
  it('records each delivery once when the database is slow', async () => {
    await createTenant();
    const tenantId = tenantIds.at(-1) ?? '';
    const secret = app.get(SecretCipher, { strict: false }).encrypt('unused');
    const endpoints = await prisma.webhookEndpoint.createManyAndReturn({
      data: Array.from({ length: 40 }, () => ({
        tenantId,
        url: `${receiverUrl}/200`,
        eventTypes: ['order.created'],
        secret,
      })),
    });
    const event = await prisma.webhookEvent.create({
      data: {
        tenantId,
        eventType: 'order.created',
        payload: {},
        deliveries: {
          create: endpoints.map(({ id }) => ({ endpointId: id })),
        },
      },
      include: { deliveries: true },
    });
    const before = received.length;

    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "WebhookEvent" WHERE id = ${event.id}::uuid FOR UPDATE`;
        await app
          .get(DeliveryQueue, { strict: false })
          .enqueue(event.deliveries);
        await sleep(3500);
      },
      { timeout: 10_000 },
    );
    const result = await settled(event.id);

    expect(result.status).toBe('DELIVERED');
    expect(result.deliveries.every((d) => d.attempts.length === 1)).toBe(true);
    expect(received.length - before).toBe(40);
  }, 30_000);

  it('rejects payloads above 100 KB', async () => {
    const apiKey = await createTenant();
    const post = (size: number): request.Test =>
      http()
        .post('/events')
        .set('X-API-Key', apiKey)
        .send({ eventType: 'a', payload: { blob: 'x'.repeat(size) } });

    await post(99 * 1024).expect(202);
    await post(101 * 1024).expect(413);
  });

  it('does not deliver to a deleted endpoint', async () => {
    const apiKey = await createTenant();
    const endpoint = await createEndpoint(apiKey, `${receiverUrl}/500`);
    const event = await prisma.webhookEvent.create({
      data: {
        tenantId: tenantIds.at(-1) ?? '',
        eventType: 'order.created',
        payload: {},
        deliveries: { create: { endpointId: endpoint.id } },
      },
      include: { deliveries: true },
    });
    await http()
      .delete(`/endpoints/${endpoint.id}`)
      .set('X-API-Key', apiKey)
      .expect(204);

    await app.get(DeliveryQueue, { strict: false }).enqueue(event.deliveries);

    const result = await settled(event.id);
    expect(result.deliveries[0]).toMatchObject({
      status: 'FAILED',
      attemptCount: 0,
    });
  });

  it('reconciles a delivery that was never enqueued', async () => {
    const apiKey = await createTenant();
    const endpoint = await createEndpoint(apiKey, `${receiverUrl}/200`);
    const event = await prisma.webhookEvent.create({
      data: {
        tenantId: tenantIds.at(-1) ?? '',
        eventType: 'order.created',
        payload: {},
        deliveries: { create: { endpointId: endpoint.id } },
      },
    });

    await worker
      .get(DeliveryReconciler, { strict: false })
      .reconcile(new Date(Date.now() + 60_000));

    expect((await settled(event.id)).status).toBe('DELIVERED');
  });

  it('delays a burst above the endpoint limit without losing any', async () => {
    const apiKey = await createTenant();
    await createEndpoint(apiKey, `${receiverUrl}/200`, {
      rateLimitMax: 2,
      rateLimitWindowMs: 1000,
    });
    const startedAt = Date.now();

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => publish(apiKey).expect(202)),
    );
    const events = await Promise.all(
      responses.map((r) => settled((r.body as { id: string }).id)),
    );

    // Two per second: the fifth has to wait for the third window.
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1900);
    for (const event of events) {
      expect(event.status).toBe('DELIVERED');
      expect(event.deliveries[0]?.attempts).toHaveLength(1);
    }
  }, 20_000);

  it('lists, replays and measures dead-lettered deliveries', async () => {
    toggleStatus = 500;
    const apiKey = await createTenant();
    const stranger = await createTenant();
    const endpoint = await createEndpoint(apiKey, `${receiverUrl}/toggle`);
    const { id } = (await publish(apiKey).expect(202)).body as { id: string };
    expect((await settled(id)).status).toBe('FAILED');

    const get = (path: string, key = apiKey): request.Test =>
      http().get(path).set('X-API-Key', key);
    const post = (path: string, key = apiKey): request.Test =>
      http().post(path).set('X-API-Key', key);

    const dlq = await get(`/dlq?endpointId=${endpoint.id}`).expect(200);
    expect(dlq.body).toMatchObject({
      meta: { total: 1 },
      data: [
        {
          eventId: id,
          failureReason: 'HTTP 500',
          lastAttempt: { attemptNumber: 3, httpStatusCode: 500 },
        },
      ],
    });

    // Still failing: a replay gets a full retry budget, then returns to the DLQ.
    await post(`/events/${id}/replay`)
      .expect(202)
      .expect({ replayed: 1, skipped: 0, remaining: 0 });
    expect((await settled(id)).deliveries[0]).toMatchObject({
      status: 'DEAD_LETTERED',
      attemptCount: 6,
    });
    await sleep(100);
    const [delivery] = (await settled(id)).deliveries;
    await expect(
      app
        .get<Queue>(getQueueToken(DEAD_LETTER_QUEUE))
        .getJob(`${delivery?.id}-r3`),
    ).resolves.toBeDefined();

    toggleStatus = 200;
    const replays = await Promise.all([
      post('/dlq/replay').send({ endpointId: endpoint.id }),
      post('/dlq/replay').send({ endpointId: endpoint.id }),
    ]);
    const total = replays.reduce(
      (sum, r) => sum + (r.body as { replayed: number }).replayed,
      0,
    );
    expect(total).toBe(1);
    expect((await settled(id)).status).toBe('DELIVERED');

    const history = await get(`/events/${id}/attempts`).expect(200);
    const { attempts } = history.body as {
      attempts: { attemptNumber: number; status: string }[];
    };
    expect(attempts.map((a) => a.attemptNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(attempts.at(-1)?.status).toBe('SUCCESS');

    const last = await get(`/events/${id}/attempts?limit=3&page=3`).expect(200);
    const lastPage = last.body as {
      attempts: { attemptNumber: number }[];
      meta: { page: number; limit: number; total: number; totalPages: number };
    };
    expect(lastPage.attempts.map((a) => a.attemptNumber)).toEqual([7]);
    expect(lastPage.meta).toEqual({
      page: 3,
      limit: 3,
      total: 7,
      totalPages: 3,
    });
    await get(`/events/${id}/attempts?limit=0`).expect(400);

    const metrics = await get('/metrics/summary').expect(200);
    expect(metrics.body).toMatchObject({
      deliveries: { total: 1, succeeded: 1 },
      successRate: 1,
      failureRate: 0,
      queueDepth: 0,
      dlqCount: 0,
    });

    await get(`/events/${id}/attempts`, stranger).expect(404);
    await post(`/events/${id}/replay`, stranger).expect(404);
    const empty = await get('/events', stranger).expect(200);
    expect(empty.body).toMatchObject({ meta: { total: 0 } });
  }, 20_000);

  it('filters and paginates events', async () => {
    const apiKey = await createTenant();
    const endpoint = await createEndpoint(apiKey, `${receiverUrl}/200`);
    for (let i = 0; i < 3; i += 1) {
      const { id } = (await publish(apiKey).expect(202)).body as { id: string };
      await settled(id);
    }
    const count = async (query: string): Promise<number> => {
      const response = await http()
        .get(`/events?${query}`)
        .set('X-API-Key', apiKey)
        .expect(200);
      return (response.body as { meta: { total: number } }).meta.total;
    };

    await expect(count('limit=2')).resolves.toBe(3);
    await expect(count('status=DELIVERED')).resolves.toBe(3);
    await expect(count('status=FAILED')).resolves.toBe(0);
    await expect(count(`endpointId=${endpoint.id}`)).resolves.toBe(3);
    await expect(count('eventType=order.paid')).resolves.toBe(0);
    await expect(count('to=2000-01-01T00:00:00Z')).resolves.toBe(0);
    await http()
      .get('/events?status=NOPE')
      .set('X-API-Key', apiKey)
      .expect(400);
    await http().get('/events?from=abc').set('X-API-Key', apiKey).expect(400);
  });

  it('evaluates a throttled delivery only twice, however long the queue', async () => {
    const apiKey = await createTenant();
    await createEndpoint(apiKey, `${receiverUrl}/200`, {
      rateLimitMax: 5,
      rateLimitWindowMs: 1000,
    });
    const service = worker.get(DeliveryService, { strict: false });
    const spy = jest.spyOn(service, 'deliver');

    const responses = await Promise.all(
      Array.from({ length: 20 }, () => publish(apiKey).expect(202)),
    );
    for (const response of responses) {
      const event = await settled((response.body as { id: string }).id);
      expect(event.status).toBe('DELIVERED');
    }

    // Once to reserve a slot and once to send, plus a few late wake-ups.
    expect(spy.mock.calls.length).toBeLessThanOrEqual(50);
    spy.mockRestore();
  }, 30_000);

  it.each(['endpointId', 'eventType', 'from', 'to', 'limit'])(
    'rejects a null %s in a bulk replay',
    async (field) => {
      const apiKey = await createTenant();

      await http()
        .post('/dlq/replay')
        .set('X-API-Key', apiKey)
        .send({ [field]: null })
        .expect(400);
    },
  );

  it('works through the dead letters instead of repeating the oldest', async () => {
    const apiKey = await createTenant();
    await createEndpoint(apiKey, `${receiverUrl}/400`);
    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const { id } = (await publish(apiKey).expect(202)).body as { id: string };
      await settled(id);
      ids.push(id);
    }

    for (let i = 0; i < 2; i += 1) {
      await http()
        .post('/dlq/replay')
        .set('X-API-Key', apiKey)
        .send({ limit: 1 })
        .expect(202);
      await sleep(500);
    }

    for (const id of ids) {
      expect((await settled(id)).deliveries[0]?.attemptCount).toBe(2);
    }
  }, 20_000);

  it('rejects a NUL character in the event type filters', async () => {
    const apiKey = await createTenant();

    for (const path of ['/events', '/dlq']) {
      await http()
        .get(`${path}?eventType=%00`)
        .set('X-API-Key', apiKey)
        .expect(400);
    }
    await http()
      .post('/dlq/replay')
      .set('X-API-Key', apiKey)
      .send({ eventType: '\u0000' })
      .expect(400);
  });
});
