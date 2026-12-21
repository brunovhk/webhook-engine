import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { generateApiKey } from '../src/auth/api-key';
import { PrismaService } from '../src/prisma/prisma.service';
import { runSeed, SeedOptions } from '../src/seed/run-seed';
import { SecretCipher } from '../src/signing/secret-cipher.service';
import { createTestApp } from './setup/app';

describe('Seed (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let cipher: SecretCipher;
  const tenantId = '00000000-0000-4000-8000-0000000000aa';
  const { key } = generateApiKey();
  const options = (extra: Partial<SeedOptions> = {}): SeedOptions => ({
    sandboxBaseUrl: 'http://localhost:3000',
    encryptionKey: Buffer.from(
      process.env['SECRET_ENCRYPTION_KEY'] ?? '',
      'hex',
    ),
    tenantId,
    ...extra,
  });
  const counts = async (): Promise<Record<string, number>> => {
    const where = { tenantId };
    return {
      endpoints: await prisma.webhookEndpoint.count({ where }),
      events: await prisma.webhookEvent.count({ where }),
      deliveries: await prisma.delivery.count({ where: { event: where } }),
      attempts: await prisma.deliveryAttempt.count({
        where: { delivery: { event: where } },
      }),
      apiKeys: await prisma.apiKey.count({ where }),
    };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    cipher = app.get(SecretCipher);
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
    await app.close();
  });

  it('fills the tenant, and running it again changes nothing', async () => {
    const first = await runSeed(prisma, cipher, options());
    const before = await counts();
    const second = await runSeed(prisma, cipher, options());

    expect(second).toEqual(first);
    expect(await counts()).toEqual(before);
    expect(before).toEqual({
      endpoints: 3,
      events: 10,
      deliveries: 11,
      attempts: 31,
      apiKeys: 0,
    });
  });

  it('keeps the same signing secret and encrypts it at rest', async () => {
    const read = async (): Promise<string[]> =>
      (
        await prisma.webhookEndpoint.findMany({
          where: { tenantId },
          orderBy: { id: 'asc' },
        })
      ).map(({ secret }) => cipher.decrypt(secret));
    const before = await read();
    await runSeed(prisma, cipher, options());

    expect(await read()).toEqual(before);
    const stored = await prisma.webhookEndpoint.findFirst({
      where: { tenantId },
    });
    expect(stored?.secret).toMatch(/^v1:/);
    expect(stored?.secret).not.toContain('whsec_');
  });

  it('explains when the API key already belongs to another key', async () => {
    const other = await prisma.tenant.create({
      data: { name: 'seed-conflict' },
    });
    const { key: taken, keyHash, keyPrefix } = generateApiKey();
    await prisma.apiKey.create({
      data: { tenantId: other.id, name: 'cli', keyHash, keyPrefix },
    });

    await expect(
      runSeed(prisma, cipher, options({ apiKey: taken })),
    ).rejects.toThrow('already used by another API key');

    await prisma.tenant.delete({ where: { id: other.id } });
  });

  it('protects the seeded endpoints from changes', async () => {
    const endpoints = await prisma.webhookEndpoint.findMany({
      where: { tenantId },
    });

    expect(endpoints.every(({ isProtectedDemo }) => isProtectedDemo)).toBe(
      true,
    );
  });

  it('creates an API key only when one is given, storing its hash', async () => {
    await expect(
      runSeed(prisma, cipher, options({ apiKey: 'whk_short' })),
    ).rejects.toThrow('SEED_API_KEY');
    expect((await counts())['apiKeys']).toBe(0);

    await runSeed(prisma, cipher, options({ apiKey: key }));
    const stored = await prisma.apiKey.findFirst({ where: { tenantId } });

    expect((await counts())['apiKeys']).toBe(1);
    expect(stored?.keyHash).not.toContain(key);
    await request(app.getHttpServer())
      .get('/dlq')
      .set('X-API-Key', key)
      .expect(200);
  });

  it('shows the dead letters, which can be replayed and then restored', async () => {
    await runSeed(prisma, cipher, options({ apiKey: key }));
    const get = (path: string): request.Test =>
      request(app.getHttpServer()).get(path).set('X-API-Key', key);

    const dlq = await get('/dlq').expect(200);
    expect((dlq.body as { meta: { total: number } }).meta.total).toBe(4);

    // No window given: the default last 24 hours must already show the history.
    const metrics = await get('/metrics/summary').expect(200);
    expect(metrics.body).toMatchObject({
      deliveries: { total: 11, succeeded: 7, deadLettered: 4, pending: 0 },
      dlqCount: 4,
    });

    const replay = await request(app.getHttpServer())
      .post('/dlq/replay')
      .set('X-API-Key', key)
      .send({})
      .expect(202);
    expect(replay.body).toMatchObject({ replayed: 4, remaining: 0 });
    expect(
      await prisma.delivery.count({
        where: { event: { tenantId }, status: 'PENDING' },
      }),
    ).toBe(4);

    await runSeed(prisma, cipher, options({ apiKey: key }));
    const restored = await get('/dlq').expect(200);
    expect((restored.body as { meta: { total: number } }).meta.total).toBe(4);
    expect((await counts())['attempts']).toBe(31);
  });
});
