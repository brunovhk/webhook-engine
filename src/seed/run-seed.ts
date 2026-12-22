import { hashApiKey } from '../auth/api-key';
import { DEMO_TENANT_ID } from '../auth/session.service';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { buildDemoData, seedEpoch, seedId } from './demo-data';

export interface SeedOptions {
  sandboxBaseUrl: string;
  /** The key the encrypted endpoint secrets are derived from. */
  encryptionKey: Buffer;
  /** Defaults to the live demo tenant. */
  tenantId?: string;
  /** Only its hash is stored. Left out, no API key is created. */
  apiKey?: string;
  /** The history is placed just before this. Defaults to the current time. */
  now?: Date;
}

export interface SeedSummary {
  tenantId: string;
  endpoints: number;
  events: number;
  deliveries: number;
  attempts: number;
  deadLetters: number;
  apiKey: boolean;
}

const API_KEY_FORMAT = /^whk_[A-Za-z0-9_-]{40,}$/;

/**
 * Fills the demo tenant with sandbox endpoints and delivery history. It can be
 * run again at any time: rows are addressed by fixed ids and rewritten, so the
 * demo goes back to this state.
 */
export async function runSeed(
  prisma: PrismaService,
  cipher: SecretCipher,
  options: SeedOptions,
): Promise<SeedSummary> {
  const tenantId = options.tenantId ?? DEMO_TENANT_ID;
  if (options.apiKey !== undefined && !API_KEY_FORMAT.test(options.apiKey)) {
    throw new Error(
      'SEED_API_KEY must look like whk_ followed by 40 or more characters',
    );
  }
  const data = buildDemoData(
    tenantId,
    options.sandboxBaseUrl,
    options.encryptionKey,
    seedEpoch(options.now ?? new Date()),
  );
  const deliveries = data.events.flatMap(({ deliveries: items }) => items);
  const attempts = deliveries.flatMap(({ attempts: items }) => items);

  await prisma.$transaction(
    async (tx) => {
      await tx.tenant.upsert({
        where: { id: tenantId },
        update: { name: 'Live Demo', isDemo: true },
        create: { id: tenantId, name: 'Live Demo', isDemo: true },
      });

      for (const endpoint of data.endpoints) {
        const fields = {
          url: endpoint.url,
          description: endpoint.description,
          eventTypes: endpoint.eventTypes,
          isActive: true,
          isProtectedDemo: true,
          deletedAt: null,
          secret: cipher.encrypt(endpoint.secret),
          previousSecret: null,
          previousSecretExpiresAt: null,
        };
        await tx.webhookEndpoint.upsert({
          where: { id: endpoint.id },
          update: fields,
          create: { id: endpoint.id, tenantId, ...fields },
        });
      }

      for (const event of data.events) {
        const fields = {
          eventType: event.eventType,
          payload: event.payload,
          status: event.status,
          createdAt: event.createdAt,
          updatedAt: event.createdAt,
        };
        await tx.webhookEvent.upsert({
          where: { id: event.id },
          update: fields,
          create: { id: event.id, tenantId, ...fields },
        });
        for (const delivery of event.deliveries) {
          const deliveryFields = {
            status: delivery.status,
            attemptCount: delivery.attempts.length,
            retryBase: 0,
            lastError: delivery.lastError,
            nextAttemptAt: null,
            createdAt: delivery.createdAt,
            updatedAt: delivery.updatedAt,
          };
          await tx.delivery.upsert({
            where: { id: delivery.id },
            update: deliveryFields,
            create: {
              id: delivery.id,
              eventId: event.id,
              endpointId: delivery.endpointId,
              ...deliveryFields,
            },
          });
          for (const attempt of delivery.attempts) {
            const { id, ...rest } = attempt;
            const attemptFields = { ...rest, createdAt: attempt.startedAt };
            await tx.deliveryAttempt.upsert({
              where: { id },
              update: attemptFields,
              create: { id, deliveryId: delivery.id, ...attemptFields },
            });
          }
        }
      }

      // Attempts made since the last seed (replays, say) are not part of it.
      await tx.deliveryAttempt.deleteMany({
        where: {
          deliveryId: { in: deliveries.map(({ id }) => id) },
          id: { notIn: attempts.map(({ id }) => id) },
        },
      });

      if (options.apiKey !== undefined) {
        const apiKeyId = seedId(tenantId, 'api-key');
        const holder = await tx.apiKey.findUnique({
          where: { keyHash: hashApiKey(options.apiKey) },
          select: { id: true },
        });
        if (holder && holder.id !== apiKeyId) {
          throw new Error('SEED_API_KEY is already used by another API key');
        }
        const fields = {
          name: 'seed',
          keyHash: hashApiKey(options.apiKey),
          keyPrefix: options.apiKey.slice(0, 12),
          revokedAt: null,
        };
        await tx.apiKey.upsert({
          where: { id: apiKeyId },
          update: fields,
          create: { id: apiKeyId, tenantId, ...fields },
        });
      }
    },
    { timeout: 30_000 },
  );

  return {
    tenantId,
    endpoints: data.endpoints.length,
    events: data.events.length,
    deliveries: deliveries.length,
    attempts: attempts.length,
    deadLetters: deliveries.filter(({ status }) => status === 'DEAD_LETTERED')
      .length,
    apiKey: options.apiKey !== undefined,
  };
}
