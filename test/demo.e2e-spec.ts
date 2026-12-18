import './setup/demo-on';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DEMO_TENANT_ID } from '../src/auth/session.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { generateSigningSecret } from '../src/signing/signature.service';
import { createTestApp } from './setup/app';

const origin = 'http://localhost:5173';
const url = 'http://localhost:3000/sandbox/receiver/ok';

describe('Live demo (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const endpointIds: string[] = [];

  const http = (): ReturnType<typeof request> => request(app.getHttpServer());

  const login = async (): Promise<string> => {
    const response = await http().post('/auth/demo-session').expect(201);
    const [cookie] = response.get('Set-Cookie') ?? [];
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    return cookie?.split(';')[0] ?? '';
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.webhookEndpoint.deleteMany({
      where: { id: { in: endpointIds } },
    });
    await app.close();
  });

  it('allows only sandbox targets and requires a trusted origin', async () => {
    const cookie = await login();
    const create = (target: string): request.Test =>
      http()
        .post('/endpoints')
        .set('Cookie', cookie)
        .send({ url: target, eventTypes: ['*'] });

    await create(url).expect(403);
    await create('https://hooks.example.com').set('Origin', origin).expect(400);
    const created = await create(url).set('Origin', origin).expect(201);
    endpointIds.push((created.body as { id: string }).id);
  });

  it('keeps protected endpoints read-only', async () => {
    const cookie = await login();
    const { id } = await prisma.webhookEndpoint.create({
      data: {
        tenantId: DEMO_TENANT_ID,
        url,
        eventTypes: ['*'],
        secret: generateSigningSecret(),
        isProtectedDemo: true,
      },
    });
    endpointIds.push(id);
    const headers = { Cookie: cookie, Origin: origin };

    await http().get(`/endpoints/${id}`).set(headers).expect(200);
    await http().patch(`/endpoints/${id}`).set(headers).send({}).expect(403);
    await http().delete(`/endpoints/${id}`).set(headers).expect(403);
    await http()
      .post(`/endpoints/${id}/rotate-secret`)
      .set(headers)
      .expect(403);
  });

  it('revokes the session on logout', async () => {
    const cookie = await login();

    await http().get('/endpoints').set('Cookie', cookie).expect(200);
    await http().post('/auth/logout').set('Cookie', cookie).expect(403);
    await http()
      .post('/auth/logout')
      .set({ Cookie: cookie, Origin: origin })
      .expect(204);
    await http().get('/endpoints').set('Cookie', cookie).expect(401);
  });

  it('rejects an unsigned cookie', async () => {
    await http()
      .get('/endpoints')
      .set('Cookie', 'demo_session=forged')
      .expect(401);
  });
});
