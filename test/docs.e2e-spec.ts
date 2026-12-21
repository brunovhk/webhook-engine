import { readFileSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestApp } from './setup/app';

interface Operation {
  summary?: string;
  security?: unknown[];
  parameters?: { name: string; in: string; description?: string }[];
  responses: Record<
    string,
    {
      headers?: Record<string, unknown>;
      content?: Record<string, { schema?: { $ref?: string } }>;
    }
  >;
}
interface Document {
  info: { description?: string; version?: string };
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, unknown> };
}

const PROTECTED_PREFIXES = ['/endpoints', '/events', '/dlq', '/metrics'];
const isProtected = (path: string): boolean =>
  PROTECTED_PREFIXES.some((prefix) => path.startsWith(prefix));

describe('API documentation (e2e)', () => {
  let app: INestApplication<App>;
  let document: Document;
  const operations = (): [string, string, Operation][] =>
    Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(
        ([method, operation]): [string, string, Operation] => [
          method.toUpperCase(),
          path,
          operation,
        ],
      ),
    );

  beforeAll(async () => {
    app = await createTestApp();
    const response = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    document = response.body as Document;
  });

  afterAll(async () => {
    await app.close();
  });

  it('describes the API, authentication and delivery headers', () => {
    const { description, version } = document.info;

    const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
      version: string;
    };
    expect(version).toBe(manifest.version);
    for (const text of [
      'X-API-Key',
      'X-Webhook-Id',
      'X-Webhook-Timestamp',
      'X-Webhook-Signature',
      'X-Webhook-Endpoint-Id',
      'Idempotency-Key',
    ]) {
      expect(description).toContain(text);
    }
  });

  it('does not pin the API to one host', () => {
    expect((document as { servers?: unknown[] }).servers ?? []).toHaveLength(0);
  });

  it('gives every operation a summary', () => {
    for (const [method, path, operation] of operations()) {
      expect(`${method} ${path}: ${operation.summary ?? ''}`).toMatch(/: \S/);
    }
  });

  it('requires the API key on every protected route', () => {
    for (const [method, path, operation] of operations()) {
      if (isProtected(path)) {
        expect(
          `${method} ${path} ${JSON.stringify(operation.security)}`,
        ).toContain('api-key');
      }
    }
  });

  it('describes every error with the shared error schema', () => {
    expect(document.components.schemas).toHaveProperty('ErrorResponseDto');
    for (const [method, path, operation] of operations()) {
      for (const [status, response] of Object.entries(operation.responses)) {
        // The health check answers 503 with its own body.
        if (Number(status) < 400 || path === '/health') {
          continue;
        }
        const ref = response.content?.['application/json']?.schema?.$ref;
        expect(`${method} ${path} ${status} ${ref}`).toMatch(
          /#\/components\/schemas\/ErrorResponseDto$/,
        );
      }
    }
  });

  it('documents the validation error on routes that take input', () => {
    const withInput: [string, string][] = [
      ['POST', '/events'],
      ['GET', '/events'],
      ['GET', '/events/{id}/attempts'],
      ['GET', '/dlq'],
      ['GET', '/metrics/summary'],
      ['POST', '/events/{id}/replay'],
      ['POST', '/dlq/replay'],
      ['POST', '/endpoints'],
      ['GET', '/endpoints'],
      ['GET', '/endpoints/{id}'],
      ['PATCH', '/endpoints/{id}'],
      ['DELETE', '/endpoints/{id}'],
      ['POST', '/endpoints/{id}/rotate-secret'],
    ];
    for (const [method, path] of withInput) {
      const operation = document.paths[path]?.[method.toLowerCase()];
      expect(
        `${method} ${path} ${Object.keys(operation?.responses ?? {}).join(',')}`,
      ).toContain('400');
    }
  });

  it('documents idempotency and the headers of limited responses', () => {
    const ingest = document.paths['/events']?.['post'];

    const key = ingest?.parameters?.find(
      ({ name }) => name === 'Idempotency-Key',
    );
    expect(key?.description).toBeTruthy();
    expect(ingest?.responses['200']?.headers).toHaveProperty(
      'Idempotent-Replayed',
    );
    for (const [method, path, operation] of operations()) {
      const limited = operation.responses['429'];
      if (limited) {
        expect(
          `${method} ${path} ${Object.keys(limited.headers ?? {}).join(',')}`,
        ).toContain('Retry-After');
      }
    }
  });

  it('documents the signature the sandbox receivers expect', () => {
    for (const [method, path, operation] of operations()) {
      if (!path.startsWith('/sandbox/')) {
        continue;
      }
      const headers = (operation.parameters ?? []).map(({ name }) => name);
      expect(`${method} ${path} ${headers.join(',')}`).toContain(
        'X-Webhook-Signature',
      );
    }
  });
});
