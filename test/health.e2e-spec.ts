import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

describe('GET /health (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports PostgreSQL and Redis as up', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200, { status: 'ok', checks: { postgres: 'up', redis: 'up' } });
  });

  it('allows a configured origin with credentials', async () => {
    const origin = 'http://localhost:5173';
    const response = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', origin);

    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not allow an unknown origin', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'https://unknown.example.com');

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});
