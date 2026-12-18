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
        const status = Number(path.slice(1)) || 200;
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

    await http().post('/sandbox/receiver/ok').send({}).expect(401);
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
          .enqueue(event.deliveries.map(({ id }) => id));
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

    await app
      .get(DeliveryQueue, { strict: false })
      .enqueue(event.deliveries.map(({ id }) => id));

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
});
