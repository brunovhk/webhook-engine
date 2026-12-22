<p align="center">
  <img src="assets/cover.png" alt="Webhook Engine: reliable, signed webhook delivery with retries, rate limits, a dead-letter queue and replay" width="100%">
</p>

# Webhook Engine

[![CI](https://github.com/brunovhk/webhook-engine/actions/workflows/ci.yml/badge.svg)](https://github.com/brunovhk/webhook-engine/actions/workflows/ci.yml)
[![Coverage](https://codecov.io/gh/brunovhk/webhook-engine/graph/badge.svg)](https://codecov.io/gh/brunovhk/webhook-engine)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A distributed webhook delivery engine built with NestJS, BullMQ, Redis, Prisma and PostgreSQL. It receives events, signs them with HMAC-SHA256 and delivers them to your endpoints, with retries, rate limits, a dead-letter queue, replay and full delivery history.

TypeScript strict mode, zero `any`.

- **Reliable**: at-least-once delivery, exponential backoff with jitter, a dead-letter queue and manual replay.
- **Safe**: signed deliveries with secret rotation, signing secrets encrypted at rest, SSRF protection and idempotent ingestion.
- **Observable**: event and attempt history, dead letters and metrics, ready for a dashboard.
- **Controlled**: per-endpoint, per-tenant and per-client rate limits, all atomic in Redis.

## Architecture

The API and the worker are separate processes (`src/main.ts` and `src/worker.ts`) and run as separate containers.

```mermaid
flowchart LR
  client([Your system]) -->|"POST /events"| api["API<br/>NestJS"]
  api -->|"event and deliveries"| pg[("PostgreSQL")]
  api -->|"delivery jobs"| redis[("Redis<br/>BullMQ")]
  redis -->|"jobs"| worker["Worker<br/>BullMQ consumer"]
  worker -->|"signed POST"| target["Your endpoint"]
  worker -->|"signed POST"| sandbox["Sandbox receivers<br/>served by the API"]
  worker -->|"attempts and status"| pg
  worker -->|"rate limit slots"| redis
  worker -->|"retries exhausted"| dlq[("webhook-dlq")]
  operator([Operator]) -->|"inspect and replay"| api
```

Each event is stored with one delivery per subscribed endpoint, then queued. The worker signs the payload, sends it, records every attempt and either finishes the delivery, schedules a retry or moves it to the dead-letter queue. A reconciler re-queues pending deliveries whose job was lost.

## Data model

Generated from `prisma/schema.prisma` by `prisma-erd-generator`. Run `npm run docs:erd` after changing the schema; CI fails if this section is out of date.

<!-- erd:start -->
```mermaid
erDiagram

        EventStatus {
            PENDING PENDING
PROCESSING PROCESSING
DELIVERED DELIVERED
PARTIALLY_FAILED PARTIALLY_FAILED
FAILED FAILED
        }
    


        DeliveryStatus {
            PENDING PENDING
SUCCESS SUCCESS
FAILED FAILED
DEAD_LETTERED DEAD_LETTERED
        }
    
  "Tenant" {
    String id "🗝️"
    String name 
    Boolean isDemo 
    DateTime createdAt 
    DateTime updatedAt 
    }
  

  "ApiKey" {
    String id "🗝️"
    String name 
    String keyHash 
    String keyPrefix 
    DateTime lastUsedAt "❓"
    DateTime revokedAt "❓"
    DateTime createdAt 
    }
  

  "WebhookEndpoint" {
    String id "🗝️"
    String url 
    String description "❓"
    String eventTypes 
    Boolean isActive 
    Boolean isProtectedDemo 
    Int timeoutMs 
    Int rateLimitMax "❓"
    Int rateLimitWindowMs "❓"
    String secret 
    String previousSecret "❓"
    DateTime previousSecretExpiresAt "❓"
    DateTime deletedAt "❓"
    DateTime createdAt 
    DateTime updatedAt 
    }
  

  "WebhookEvent" {
    String id "🗝️"
    String eventType 
    Json payload 
    String idempotencyKey "❓"
    EventStatus status 
    DateTime createdAt 
    DateTime updatedAt 
    }
  

  "Delivery" {
    String id "🗝️"
    DeliveryStatus status 
    Int attemptCount 
    Int retryBase 
    String lastError "❓"
    DateTime nextAttemptAt "❓"
    DateTime createdAt 
    DateTime updatedAt 
    }
  

  "DeliveryAttempt" {
    String id "🗝️"
    Int attemptNumber 
    DeliveryStatus status 
    Int httpStatusCode "❓"
    Int latencyMs "❓"
    String responseBodySnippet "❓"
    String errorMessage "❓"
    DateTime startedAt 
    DateTime completedAt "❓"
    DateTime createdAt 
    }
  
    "ApiKey" }o--|| "Tenant" : "tenant"
    "WebhookEndpoint" }o--|| "Tenant" : "tenant"
    "WebhookEvent" |o--|| "EventStatus" : "enum:status"
    "WebhookEvent" }o--|| "Tenant" : "tenant"
    "Delivery" |o--|| "DeliveryStatus" : "enum:status"
    "Delivery" }o--|| "WebhookEvent" : "event"
    "Delivery" }o--|| "WebhookEndpoint" : "endpoint"
    "DeliveryAttempt" |o--|| "DeliveryStatus" : "enum:status"
    "DeliveryAttempt" }o--|| "Delivery" : "delivery"
```
<!-- erd:end -->

## Run with Docker

```bash
cp .env.example .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 16)/" .env
sed -i "s/^SECRET_ENCRYPTION_KEY=.*/SECRET_ENCRYPTION_KEY=$(openssl rand -hex 32)/" .env
sed -i "s/^DEMO_SESSION_SECRET=.*/DEMO_SESSION_SECRET=$(openssl rand -hex 32)/" .env
LIVE_DEMO_ENABLED=true docker compose up -d --build --wait
curl http://localhost:3000/health
```

This starts the API, the worker, PostgreSQL and Redis. The API applies the migrations on start. Interactive documentation is at `http://localhost:3000/docs`.

Create a tenant and its API key; the key is shown only once:

```bash
docker compose exec api node dist/cli/create-api-key.js --name "Local"
```

### Demo data

The seed fills the live demo tenant with three protected sandbox endpoints and delivery history, including four dead-lettered deliveries ready to replay. It does not run on its own:

```bash
docker compose exec api npx prisma db seed
```

It is safe to run again: it rewrites its own rows, so the seeded endpoints, events and dead letters go back to this state. Anything you created yourself in the tenant stays, and so do jobs already queued for a seeded delivery. Ids, secrets and the shape of the history are fixed; only the timestamps move: they are placed just before the time you run it (rounded down to the hour), so the default 24 hour metrics already show it. It keeps no secrets in the repository: endpoint secrets are derived from `SECRET_ENCRYPTION_KEY`. To also create an API key for the demo tenant, set `SEED_API_KEY` in `.env` (`whk_` plus 40 or more characters); only its hash is stored.

## Quickstart: try it in five minutes with Swagger UI

You need the stack from the previous section, running with `LIVE_DEMO_ENABLED=true`, and an API key. For faster retries, start it with `DELIVERY_BACKOFF_BASE_MS=500`.

1. Open `http://localhost:3000/docs`, click **Authorize** and paste your API key.
2. **Create a sandbox endpoint**: `POST /endpoints` with
   `{ "url": "http://api:3000/sandbox/receiver/always-fail", "eventTypes": ["*"] }`.
   Keep the `id` and the `secret` from the response; the secret is shown only once.
3. **Ingest an event**: `POST /events` with
   `{ "eventType": "order.created", "payload": { "orderId": 1 } }`, and an `Idempotency-Key` such as `order-1`. Keep the event `id`.
4. **Inspect the attempts and metrics**: `GET /events/{id}/attempts` shows each try with its status, latency and response, and `GET /metrics/summary` the success rate and counts.
5. **Reach the DLQ**: after the retries are used up, the delivery appears in `GET /dlq` with its failure reason.
6. **Fix the endpoint and replay**: `PATCH /endpoints/{id}` with
   `{ "url": "http://api:3000/sandbox/receiver/ok" }`, then `POST /dlq/replay` with `{}`.
   `GET /events/{id}/attempts` now ends in a successful attempt, and the event is `DELIVERED`.

## Authentication

Send your key in the `X-API-Key` header. With `LIVE_DEMO_ENABLED=true`, `POST /auth/demo-session` starts an `HttpOnly` cookie session for the demo tenant instead, so a browser never holds a raw key. Cookie-authenticated changes require an `Origin` listed in `CORS_ORIGINS`, and target URLs are limited to the sandbox receivers. Protected demo endpoints cannot be changed or deleted.

## API reference

The full reference, with examples, is the Swagger UI at `/docs`.

| Method | Path | Description |
|---|---|---|
| `POST` | `/endpoints` | Register an endpoint and receive its signing secret |
| `GET` | `/endpoints` | List endpoints (`page`, `limit`) |
| `GET` | `/endpoints/:id` | Get one endpoint |
| `PATCH` | `/endpoints/:id` | Update an endpoint |
| `DELETE` | `/endpoints/:id` | Delete, keeping delivery history |
| `POST` | `/endpoints/:id/rotate-secret` | Rotate the secret (`gracePeriodSeconds`) |
| `POST` | `/events` | Ingest an event and fan it out |
| `GET` | `/events` | Events, filtered by `status`, `eventType`, `endpointId`, `from`, `to` |
| `GET` | `/events/:id/attempts` | Attempt history of an event, 20 per page (`page`, `limit` up to 100) |
| `GET` | `/dlq` | Dead-lettered deliveries with the last attempt |
| `GET` | `/metrics/summary` | Success rate, latency, pending and dead-lettered counts |
| `POST` | `/events/:id/replay` | Replay failed deliveries of an event |
| `POST` | `/dlq/replay` | Replay dead-lettered deliveries in bulk (up to 500) |
| `POST` | `/auth/demo-session` | Start a demo cookie session (live demo only) |
| `GET` | `/health` | PostgreSQL and Redis status |

`GET /events/:id/attempts` returns the first 20 attempts unless you ask for more: follow `meta.totalPages` to read them all.

Errors always have the body `{ "statusCode", "message", "error" }`.

### Events and idempotency

```bash
curl -X POST http://localhost:3000/events \
  -H "X-API-Key: $API_KEY" -H "Idempotency-Key: order-1" \
  -H "Content-Type: application/json" \
  -d '{"eventType":"order.created","payload":{"orderId":1}}'
```

A new event returns `202`. Repeating the same request with the same key returns `200` with `Idempotent-Replayed: true`; reusing the key with other content returns `409`. Uniqueness is enforced per tenant by the database, so concurrent requests cannot duplicate an event.

### Delivery and retries

The worker POSTs `{ "id", "type", "createdAt", "data" }` to every subscribed endpoint, with `X-Webhook-Id`, `X-Webhook-Endpoint-Id`, `X-Webhook-Timestamp` and `X-Webhook-Signature`. Delivery is at-least-once: deduplicate on `X-Webhook-Id`.

- `2xx` is success. Redirects are not followed.
- `408`, `429`, `5xx`, timeouts and network errors are retried with exponential backoff and jitter (`DELIVERY_MAX_ATTEMPTS`, `DELIVERY_BACKOFF_BASE_MS`).
- Other responses, and exhausted retries, move the delivery to the `webhook-dlq` queue as `DEAD_LETTERED`.
- Each endpoint has its own timeout, and stored response snippets are cut at 2 KB.

`WORKER_CONCURRENCY` (1 to 40, default 10) also sizes the database pool: each process opens up to `WORKER_CONCURRENCY + 5` connections. Check PostgreSQL's `max_connections` before running several worker replicas.

### Rate limiting

| Limit | Setting | When exceeded |
|---|---|---|
| Per endpoint | `rateLimitMax` and `rateLimitWindowMs` on the endpoint | The delivery is postponed without using an attempt |
| Ingestion, per tenant | `INGEST_RATE_LIMIT_PER_MINUTE` (600) | `429` with `Retry-After` |
| Demo sessions, per client | `DEMO_SESSION_RATE_LIMIT_PER_MINUTE` (10) | `429` with `Retry-After` |
| Replay, per tenant | `REPLAY_RATE_LIMIT_PER_MINUTE` (10) | `429` with `Retry-After` |

Limits use an atomic sliding window in Redis. IPv6 clients count per `/64` network. A throttled delivery books its own future slot; delivery order is not guaranteed. Behind a reverse proxy, set `TRUST_PROXY` to the number of proxies so the client address is read correctly.

### Replay

A replay keeps the attempt history, numbering continues, and grants a new retry budget. Deliveries of disabled or deleted endpoints are skipped.

## Verify a delivery (for webhook consumers)

Every delivery is signed with HMAC-SHA256 over `<timestamp>.<raw body>`. Compute it from the **raw bytes** you received, compare in constant time and reject old timestamps. While a secret is rotating, the header carries two `v1` values, and either one is valid.

`X-Webhook-Signature: t=1767225600,v1=5257a869e7ecebeda32affa62cdca3fa51cad7e77a0e56ff536d0ce8e108d8bd`

<!-- verify:start -->
```ts
import { createHmac, timingSafeEqual } from 'node:crypto';

const TOLERANCE_SECONDS = 300;

/**
 * `rawBody` is the exact body received (not re-serialised JSON), `header` the
 * X-Webhook-Signature value and `secret` the endpoint's `whsec_...` secret.
 */
export function verifyWebhook(
  rawBody: string,
  header: string,
  secret: string,
): boolean {
  const parts = header.split(',');
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  if (!timestamp || !/^\d+$/.test(timestamp)) {
    return false;
  }
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
    return false;
  }

  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest();
  return parts
    .filter((part) => part.startsWith('v1='))
    .some((part) => {
      const candidate = Buffer.from(part.slice(3), 'hex');
      return (
        candidate.length === expected.length &&
        timingSafeEqual(candidate, expected)
      );
    });
}
```
<!-- verify:end -->

With Express, read the body as raw bytes before any JSON parsing, and answer `2xx` quickly:

```ts
app.post('/webhooks', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.header('X-Webhook-Signature') ?? '';
  const secret = process.env.WEBHOOK_SECRET ?? '';
  if (!verifyWebhook(req.body.toString('utf8'), signature, secret)) {
    return res.sendStatus(401);
  }
  // Deduplicate on the X-Webhook-Id header, then handle the event.
  res.sendStatus(200);
});
```

## Sandbox receivers

Available when `LIVE_DEMO_ENABLED=true` or outside production. With Docker, register `http://api:3000/sandbox/receiver/<name>`. Every receiver rejects requests without a valid signature.

| Name | Behaviour |
|---|---|
| `ok` | Returns `200` |
| `flaky` | Fails the first two attempts of each event |
| `always-fail` | Always returns `500` |
| `slow` | Waits `delayMs` (default 15000) before answering |

## Configuration

Copy `.env.example` and adjust. The main settings:

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL`, `REDIS_HOST`, `REDIS_PORT` | | Connections (set by Docker Compose) |
| `SECRET_ENCRYPTION_KEY` | | 32 bytes as hex; encrypts signing secrets at rest. Losing or changing it means rotating every secret |
| `DEMO_SESSION_SECRET` | | 32+ characters; signs the demo session cookie |
| `CORS_ORIGINS` | `http://localhost:5173` | Allowed origins (`*` is not accepted) |
| `LIVE_DEMO_ENABLED` | `false` | Sandbox receivers, cookie sessions, sandbox-only targets |
| `SANDBOX_BASE_URL` | | Origin that serves the sandbox receivers |
| `WORKER_CONCURRENCY` | `10` | Parallel deliveries per worker |
| `DELIVERY_MAX_ATTEMPTS` | `5` | Attempts before a delivery is dead-lettered |
| `DELIVERY_BACKOFF_BASE_MS` | `2000` | Base of the exponential backoff |
| `INGEST_RATE_LIMIT_PER_MINUTE` | `600` | Events per tenant per minute |
| `DEMO_SESSION_RATE_LIMIT_PER_MINUTE` | `10` | Demo sessions per client per minute |
| `REPLAY_RATE_LIMIT_PER_MINUTE` | `10` | Replay calls per tenant per minute |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the API |

## Local development

```bash
npm ci
cp .env.example .env   # fill in the secrets as above
docker compose up -d postgres redis
npx prisma migrate deploy
npm run prisma:generate
npm run start:dev
# in another terminal
npm run build && npm run start:worker
```

The demo seed runs the compiled code, so build first: `npm run build && npx prisma db seed`.

## Quality checks

```bash
npm run lint
npm run typecheck
npm test
npm run test:e2e   # requires PostgreSQL and Redis
npm run build
```

Add coverage with `npm run test:cov` (unit tests) and `npm run test:e2e:cov` (end-to-end tests). Each fails if coverage drops below its minimum, set in the `jest` section of `package.json` and in `test/jest-e2e.json`.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`:

| Job | What it does |
|---|---|
| `quality` | With PostgreSQL 16 and Redis 7: applies the migrations, checks the ERD above, then lint, type-check, unit tests with coverage, end-to-end tests with coverage and the production build. Coverage goes to Codecov and is attached to the run. |
| `docker-smoke` | Builds the images, starts the Compose stack, delivers one event to a sandbox receiver and checks the result. |

Actions are pinned to commit SHAs and Dependabot (`.github/dependabot.yml`) proposes weekly updates for them, for npm packages and for the Docker base image.

Secrets are generated on each run and never stored in the repository. To run the smoke test locally, stop anything using ports 3000, 5432 and 6379, then run `scripts/smoke.sh`: it uses its own Compose project and removes it afterwards.

## Known limitations

- Deliveries waiting on a throttled endpoint keep their booked times when its limit is raised or removed, or when the endpoint is disabled or deleted; they finish at their slot.
- A bulk replay that fails midway answers `500`; the deliveries it had already reset are re-queued by the reconciler.
- In rare races a replay can leave a stale entry in the `webhook-dlq` queue. `GET /dlq` reads the database and is not affected.
- Delivery order is not guaranteed.

## License

[MIT](LICENSE)
