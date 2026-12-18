# Webhook Engine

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

## Local development

```bash
npm ci
cp .env.example .env
docker compose up -d postgres redis
npx prisma migrate deploy
npm run prisma:generate
npm run start:dev
```

## Quality checks

```bash
npm run lint
npm run typecheck
npm test
npm run test:e2e   # requires PostgreSQL and Redis
npm run build
```
