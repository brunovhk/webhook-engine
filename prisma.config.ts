import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not required by `prisma generate`, so a missing value must not throw here.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
