import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppConfigModule } from '../config/config.module';
import { Env } from '../config/env';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { runSeed } from './run-seed';

@Module({
  imports: [AppConfigModule, PrismaModule],
  providers: [SecretCipher],
})
class SeedModule {}

async function run(): Promise<void> {
  const app = await NestFactory.createApplicationContext(SeedModule, {
    logger: ['error'],
  });
  try {
    const config = app.get<ConfigService<Env, true>>(ConfigService);
    const sandboxBaseUrl = config.get('SANDBOX_BASE_URL', { infer: true });
    const encryptionKey = config.get('SECRET_ENCRYPTION_KEY', { infer: true });
    const summary = await runSeed(
      app.get(PrismaService),
      app.get(SecretCipher),
      {
        sandboxBaseUrl,
        encryptionKey: Buffer.from(encryptionKey, 'hex'),
        // Read here only: it is not part of the application's configuration.
        apiKey: process.env['SEED_API_KEY'] || undefined,
      },
    );
    process.stdout.write(
      `Seeded tenant ${summary.tenantId}: ${summary.endpoints} endpoints, ` +
        `${summary.events} events, ${summary.attempts} attempts, ` +
        `${summary.deadLetters} dead-lettered deliveries` +
        `${summary.apiKey ? ', API key from SEED_API_KEY' : ', SEED_API_KEY not set'}\n`,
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
