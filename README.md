# Webhook Engine

A distributed webhook delivery engine built with NestJS, BullMQ, Redis, Prisma and PostgreSQL.

TypeScript strict mode, zero `any`.

## Run with Docker

```bash
cp .env.example .env   # then set DEMO_SESSION_SECRET and POSTGRES_PASSWORD
docker compose up --build
curl http://localhost:3000/health
```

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
