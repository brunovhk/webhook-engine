import { INestApplication, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DESCRIPTION = `
Receives events, signs them and delivers them to your webhook endpoints, with
retries, rate limits, a dead-letter queue and manual replay.

## Authentication
Send your key in the \`X-API-Key\` header. Every route except \`/health\`, the
demo session and the sandbox receivers needs it. In live demo mode a browser
can use the \`demo_session\` cookie instead.

## Sending events
\`POST /events\` fans an event out to every active endpoint subscribed to its
type (or to \`*\`). Add an \`Idempotency-Key\` header to make retries safe.

## What your endpoint receives
A \`POST\` with a JSON body \`{ id, type, createdAt, data }\` and these headers:

| Header | Meaning |
|---|---|
| \`X-Webhook-Id\` | The event id. Deliveries are at-least-once: deduplicate on it. |
| \`X-Webhook-Timestamp\` | Unix seconds when the delivery was signed. |
| \`X-Webhook-Signature\` | \`t=<timestamp>,v1=<hex>\`; two \`v1\` values appear while a secret is rotating. |
| \`X-Webhook-Endpoint-Id\` | The endpoint the delivery is for. |

The signature is an HMAC-SHA256 of \`<timestamp>.<raw body>\` with the endpoint
secret. Verify it over the raw bytes, compare in constant time and reject old
timestamps.

## Errors
Every error has the same body: \`{ statusCode, message, error }\`. Rate limited
requests also carry a \`Retry-After\` header.
`;

function version(): string {
  try {
    const manifest = JSON.parse(
      readFileSync(join(__dirname, '..', 'package.json'), 'utf8'),
    ) as { version?: string };
    return manifest.version ?? '0.0.0';
  } catch (error) {
    Logger.warn(
      `Could not read the version from package.json: ${String(error)}`,
      'Docs',
    );
    return '0.0.0';
  }
}

export function setupDocs(app: INestApplication): void {
  const options = new DocumentBuilder()
    .setTitle('Webhook Engine')
    .setDescription(DESCRIPTION.trim())
    .setVersion(version())
    .setLicense('MIT', 'https://opensource.org/licenses/MIT')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-API-Key' }, 'api-key')
    .addTag('endpoints', 'Register and manage webhook endpoints')
    .addTag('events', 'Ingest events')
    .addTag(
      'observability',
      'Event history, attempts, dead letters and metrics',
    )
    .addTag('replay', 'Replay failed and dead-lettered deliveries')
    .addTag('sandbox', 'Built-in receivers to try the engine')
    .addTag('auth', 'Cookie sessions for the live demo')
    .addTag('health', 'Liveness and dependency checks')
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, options),
  );
}
