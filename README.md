# Webhook Engine

[![CI](https://github.com/brunovhk/webhook-engine/actions/workflows/ci.yml/badge.svg)](https://github.com/brunovhk/webhook-engine/actions/workflows/ci.yml)

A distributed webhook delivery engine built with NestJS, BullMQ, Redis, Prisma and PostgreSQL.

TypeScript strict mode, zero `any`.

## Run with Docker

```bash
cp .env.example .env   # then set POSTGRES_PASSWORD, DEMO_SESSION_SECRET and SECRET_ENCRYPTION_KEY
docker compose up --build
curl http://localhost:3000/health
```

## Authentication

Create a tenant and its API key. The key is shown only once.

```bash
docker compose exec api node dist/cli/create-api-key.js --name "Local"
```

Send it in the `X-API-Key` header. Interactive docs are at `http://localhost:3000/docs`.

With `LIVE_DEMO_ENABLED=true`, `POST /auth/demo-session` starts an `HttpOnly`
cookie session for the demo tenant. Cookie-authenticated mutations require an
`Origin` listed in `CORS_ORIGINS`, and target URLs are limited to the sandbox
receivers.

## Endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/endpoints` | Register an endpoint and receive its signing secret |
| `GET` | `/endpoints` | List endpoints (`page`, `limit`) |
| `GET` | `/endpoints/:id` | Get one endpoint |
| `PATCH` | `/endpoints/:id` | Update an endpoint |
| `DELETE` | `/endpoints/:id` | Delete, keeping delivery history |
| `POST` | `/endpoints/:id/rotate-secret` | Rotate the secret (`gracePeriodSeconds`) |

Signing secrets are encrypted at rest with `SECRET_ENCRYPTION_KEY`. Losing or
changing that key means every secret has to be rotated.

## Events and delivery

```bash
curl -X POST http://localhost:3000/events \
  -H "X-API-Key: $API_KEY" -H "Idempotency-Key: order-1" \
  -H "Content-Type: application/json" \
  -d '{"eventType":"order.created","payload":{"orderId":1}}'
```

A new event returns `202`. Repeating the same request with the same key returns
`200` with `Idempotent-Replayed: true`; reusing the key with other content
returns `409`.

The worker POSTs `{ "id", "type", "createdAt", "data" }` to every subscribed
endpoint, with `X-Webhook-Id`, `X-Webhook-Endpoint-Id`, `X-Webhook-Timestamp`
and `X-Webhook-Signature`. Delivery is at-least-once: deduplicate on
`X-Webhook-Id`.

- `2xx` is success. Redirects are not followed.
- `408`, `429`, `5xx`, timeouts and network errors are retried with exponential
  backoff and jitter (`DELIVERY_MAX_ATTEMPTS`, `DELIVERY_BACKOFF_BASE_MS`).
- Other responses, and exhausted retries, move the delivery to the
  `webhook-dlq` queue as `DEAD_LETTERED`.

`WORKER_CONCURRENCY` (1 to 40, default 10) also sizes the database pool: each
process opens up to `WORKER_CONCURRENCY + 5` connections. Check PostgreSQL's
`max_connections` before running several worker replicas.

## Rate limiting

| Limit | Setting | When exceeded |
|---|---|---|
| Per endpoint | `rateLimitMax` and `rateLimitWindowMs` on the endpoint | The delivery is postponed without using an attempt |
| Ingestion, per tenant | `INGEST_RATE_LIMIT_PER_MINUTE` (600) | `429` with `Retry-After` |
| Demo sessions, per IP | `DEMO_SESSION_RATE_LIMIT_PER_MINUTE` (10) | `429` with `Retry-After` |
| Replay, per tenant | `REPLAY_RATE_LIMIT_PER_MINUTE` (10) | `429` with `Retry-After` |

Limits use an atomic sliding window in Redis. A throttled delivery books its own
future slot; delivery order is not guaranteed. A new endpoint limit applies to
new bookings, while deliveries already waiting keep their times.
Behind a reverse proxy, set `TRUST_PROXY` to the
number of proxies so the client IP is read correctly.

## Observability and replay

| Method | Path | Description |
|---|---|---|
| `GET` | `/events` | Events, filtered by `status`, `eventType`, `endpointId`, `from`, `to` |
| `GET` | `/events/:id/attempts` | Attempt history of an event |
| `GET` | `/dlq` | Dead-lettered deliveries with the last attempt |
| `GET` | `/metrics/summary` | Success rate, latency, pending and dead-lettered counts |
| `POST` | `/events/:id/replay` | Replay failed deliveries of an event |
| `POST` | `/dlq/replay` | Replay dead-lettered deliveries in bulk (up to 500) |

A replay keeps the attempt history and grants a new retry budget.

## Sandbox receivers

Available when `LIVE_DEMO_ENABLED=true` or outside production. With Docker, set
`LIVE_DEMO_ENABLED=true` and register `http://api:3000/sandbox/receiver/<name>`.

Every receiver rejects requests without a valid signature.

| Name | Behaviour |
|---|---|
| `ok` | Returns `200` |
| `flaky` | Fails the first two attempts of each event |
| `always-fail` | Always returns `500` |
| `slow` | Waits `delayMs` (default 15000) before answering |

## Local development

```bash
npm ci
cp .env.example .env
docker compose up -d postgres redis
npx prisma migrate deploy
npm run prisma:generate
npm run start:dev
# in another terminal
npm run build && npm run start:worker
```

## Quality checks

```bash
npm run lint
npm run typecheck
npm test
npm run test:e2e   # requires PostgreSQL and Redis
npm run build
```

Add coverage with `npm run test:cov` (unit tests) and `npm run test:e2e:cov`
(end-to-end tests). Each fails if coverage drops below its minimum, set in the
`jest` section of `package.json` and in `test/jest-e2e.json`.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`:

| Job | What it does |
|---|---|
| `quality` | With PostgreSQL 16 and Redis 7: applies the migrations, then lint, type-check, unit tests with coverage, end-to-end tests with coverage and the production build. The coverage report is attached to the run. |
| `docker-smoke` | Builds the images, starts the Compose stack, delivers one event to a sandbox receiver and checks the result. |

Actions are pinned to commit SHAs and Dependabot (`.github/dependabot.yml`)
proposes weekly updates for them, for npm packages and for the Docker base image.

Secrets are generated on each run and never stored in the repository. To run
the smoke test locally, stop anything using ports 3000, 5432 and 6379, then run
`scripts/smoke.sh`: it uses its own Compose project and removes it afterwards.
