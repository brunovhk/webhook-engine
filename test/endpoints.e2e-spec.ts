import './setup/demo-off';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { ApiKeyService } from '../src/auth/api-key.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SecretCipher } from '../src/signing/secret-cipher.service';
import { createTestApp } from './setup/app';

interface EndpointBody {
  id: string;
  secret?: string;
  url: string;
  previousSecretExpiresAt: string | null;
}

describe('Endpoints (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const tenantIds: string[] = [];
  let apiKey: string;
  let otherApiKey: string;

  const payload = {
    url: 'https://hooks.example.com/in',
    eventTypes: ['order.created'],
  };

  const http = (): ReturnType<typeof request> => request(app.getHttpServer());

  const createEndpoint = async (): Promise<EndpointBody> => {
    const response = await http()
      .post('/endpoints')
      .set('X-API-Key', apiKey)
      .send(payload)
      .expect(201);
    return response.body as EndpointBody;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const keys = app.get(ApiKeyService);
    for (const name of ['e2e-a', 'e2e-b']) {
      const created = await keys.createTenantWithKey(name);
      tenantIds.push(created.tenantId);
      if (name === 'e2e-a') {
        apiKey = created.apiKey;
      } else {
        otherApiKey = created.apiKey;
      }
    }
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await app.close();
  });

  it('rejects missing, unknown and revoked API keys', async () => {
    await http().get('/endpoints').expect(401);
    await http().get('/endpoints').set('X-API-Key', 'whk_unknown').expect(401);

    const revoked = await app.get(ApiKeyService).createTenantWithKey('e2e-r');
    tenantIds.push(revoked.tenantId);
    await prisma.apiKey.updateMany({
      where: { tenantId: revoked.tenantId },
      data: { revokedAt: new Date() },
    });
    await http().get('/endpoints').set('X-API-Key', revoked.apiKey).expect(401);
  });

  it('hides the demo routes when the demo is disabled', async () => {
    await http().post('/auth/demo-session').expect(404);
  });

  it('returns the secret once and stores it encrypted', async () => {
    const created = await createEndpoint();
    expect(created.secret).toMatch(/^whsec_/);

    const stored = await prisma.webhookEndpoint.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(stored.secret).not.toContain(created.secret);
    expect(app.get(SecretCipher).decrypt(stored.secret)).toBe(created.secret);

    const read = await http()
      .get(`/endpoints/${created.id}`)
      .set('X-API-Key', apiKey)
      .expect(200);
    expect(read.body).not.toHaveProperty('secret');
    expect(read.body).not.toHaveProperty('previousSecret');
  });

  it.each([
    { url: 'ftp://example.com' },
    { eventTypes: [] },
    { eventTypes: ['Not Valid'] },
    { timeoutMs: 10 },
    { timeoutMs: null },
    { rateLimitMax: 10 },
    { isProtectedDemo: true },
  ])('rejects the invalid input %j', async (override) => {
    await http()
      .post('/endpoints')
      .set('X-API-Key', apiKey)
      .send({ ...payload, ...override })
      .expect(400);
  });

  it('updates an endpoint and keeps the rate limit pair consistent', async () => {
    const { id } = await createEndpoint();
    const patch = (body: object): request.Test =>
      http().patch(`/endpoints/${id}`).set('X-API-Key', apiKey).send(body);

    await patch({ rateLimitMax: 5, rateLimitWindowMs: 1000 }).expect(200);
    await patch({ rateLimitMax: null }).expect(400);
    await patch({ url: null }).expect(400);
    await patch({ rateLimitMax: null, rateLimitWindowMs: null }).expect(200);
  });

  it('isolates tenants', async () => {
    const { id } = await createEndpoint();
    const as = { 'X-API-Key': otherApiKey };

    await http().get(`/endpoints/${id}`).set(as).expect(404);
    await http().patch(`/endpoints/${id}`).set(as).send({}).expect(404);
    await http().delete(`/endpoints/${id}`).set(as).expect(404);
    await http().post(`/endpoints/${id}/rotate-secret`).set(as).expect(404);
    const list = await http().get('/endpoints').set(as).expect(200);
    expect(list.body).toMatchObject({ data: [], meta: { total: 0 } });
  });

  it('soft deletes', async () => {
    const { id } = await createEndpoint();
    const auth = { 'X-API-Key': apiKey };

    await http().delete(`/endpoints/${id}`).set(auth).expect(204);
    await http().get(`/endpoints/${id}`).set(auth).expect(404);
    await http().delete(`/endpoints/${id}`).set(auth).expect(404);
    const stored = await prisma.webhookEndpoint.findUniqueOrThrow({
      where: { id },
    });
    expect(stored.deletedAt).not.toBeNull();
  });

  it('rotates the secret with and without a grace period', async () => {
    const created = await createEndpoint();
    const rotate = (): request.Test =>
      http()
        .post(`/endpoints/${created.id}/rotate-secret`)
        .set('X-API-Key', apiKey);
    const cipher = app.get(SecretCipher);

    const first = (await rotate().expect(200)).body as EndpointBody;
    expect(first.secret).not.toBe(created.secret);
    expect(first.previousSecretExpiresAt).not.toBeNull();
    const stored = await prisma.webhookEndpoint.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(cipher.decrypt(stored.previousSecret ?? '')).toBe(created.secret);

    const second = (await rotate().send({ gracePeriodSeconds: 0 }).expect(200))
      .body as EndpointBody;
    expect(second.previousSecretExpiresAt).toBeNull();
  });

  it('paginates and validates ids', async () => {
    const auth = { 'X-API-Key': apiKey };
    const page = await http().get('/endpoints?limit=1').set(auth).expect(200);

    expect((page.body as { data: unknown[] }).data).toHaveLength(1);
    await http().get('/endpoints?limit=500').set(auth).expect(400);
    await http().get('/endpoints/not-a-uuid').set(auth).expect(400);
  });

  it('documents the API key scheme', async () => {
    const response = await http().get('/docs-json').expect(200);

    expect(response.body).toHaveProperty(
      'components.securitySchemes.api-key.name',
      'X-API-Key',
    );
  });
});
