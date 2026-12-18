import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { parseArgs } from 'node:util';
import { ApiKeyService } from '../auth/api-key.service';
import { AppConfigModule } from '../config/config.module';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [AppConfigModule, PrismaModule],
  providers: [ApiKeyService],
})
class CliModule {}

async function run(): Promise<void> {
  const { values } = parseArgs({ options: { name: { type: 'string' } } });
  const name = values.name?.trim();
  if (!name) {
    throw new Error('Usage: create-api-key --name "<tenant name>"');
  }

  const app = await NestFactory.createApplicationContext(CliModule, {
    logger: ['error'],
  });
  try {
    const { tenantId, apiKey } = await app
      .get(ApiKeyService)
      .createTenantWithKey(name);
    process.stdout.write(
      `Tenant: ${tenantId}\nAPI key (shown only once): ${apiKey}\n`,
    );
  } finally {
    await app.close();
  }
}

run().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
