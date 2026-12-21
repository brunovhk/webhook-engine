FROM node:26-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl

FROM base AS build
ENV DISABLE_ERD=true
COPY package.json package-lock.json ./
RUN npm ci
COPY nest-cli.json tsconfig.json tsconfig.build.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src
RUN npm run build

FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
# The Prisma CLI is a dev dependency, but the API container needs it for migrations.
RUN npm install --no-save --omit=dev prisma@7.10.1

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
