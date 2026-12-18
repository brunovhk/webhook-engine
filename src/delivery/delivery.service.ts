import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import {
  assertAllowedTargetUrl,
  isPublicAddress,
} from '../endpoints/url-policy';
import {
  Delivery,
  DeliveryStatus,
  WebhookEndpoint,
  WebhookEvent,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { activeSecrets, SignatureService } from '../signing/signature.service';
import { DeliveryQueue } from './delivery.queue';
import { computeBackoffMs } from './domain/backoff';
import { classifyResponse } from './domain/classify';
import { deriveEventStatus } from './domain/event-status';
import { SendResult, sendWebhook } from './http-delivery';

type LoadedDelivery = Delivery & {
  event: WebhookEvent;
  endpoint: WebhookEndpoint;
};

// Sibling deliveries queue up on the event row. A result that expires while
// waiting would be sent again, so allow far more than Prisma's 5s default.
const RECORD_TRANSACTION = { maxWait: 10_000, timeout: 30_000 };

interface Resolution {
  status: DeliveryStatus;
  lastError: string | null;
  nextAttemptAt: Date | null;
}

export class RetryableDeliveryError extends Error {
  constructor(
    message: string,
    readonly delayMs: number,
  ) {
    super(message);
  }
}

@Injectable()
export class DeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipher,
    private readonly signatures: SignatureService,
    private readonly queue: DeliveryQueue,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Makes one delivery attempt. Throws `RetryableDeliveryError` when the job
   * must be retried. Delivery is at-least-once.
   */
  async deliver(deliveryId: string): Promise<void> {
    const delivery = await this.prisma.delivery.findUnique({
      where: { id: deliveryId },
      include: { event: true, endpoint: true },
    });
    if (!delivery) {
      return;
    }
    if (delivery.status === 'DEAD_LETTERED') {
      // A previous run may have stopped before reaching the DLQ.
      await this.queue.deadLetter(delivery.id);
      return;
    }
    if (delivery.status !== 'PENDING') {
      return;
    }
    if (delivery.endpoint.deletedAt || !delivery.endpoint.isActive) {
      await this.close(delivery, 'Endpoint is disabled or deleted');
      return;
    }

    const startedAt = new Date();
    const result = await this.send(delivery);
    const attemptNumber = delivery.attemptCount + 1;
    const outcome = classifyResponse(result);
    const exhausted =
      attemptNumber >=
      this.config.get('DELIVERY_MAX_ATTEMPTS', { infer: true });
    const error =
      outcome === 'success'
        ? null
        : (result.error ?? `HTTP ${result.statusCode}`);

    const delayMs =
      outcome === 'retry' && !exhausted
        ? computeBackoffMs(
            attemptNumber,
            this.config.get('DELIVERY_BACKOFF_BASE_MS', { infer: true }),
          )
        : null;
    const status: DeliveryStatus =
      outcome === 'success'
        ? 'SUCCESS'
        : delayMs === null
          ? 'DEAD_LETTERED'
          : 'PENDING';

    await this.record(
      delivery,
      {
        status,
        lastError: error,
        nextAttemptAt: delayMs === null ? null : new Date(Date.now() + delayMs),
      },
      {
        attemptNumber,
        status: outcome === 'success' ? 'SUCCESS' : 'FAILED',
        httpStatusCode: result.statusCode,
        latencyMs: result.latencyMs,
        responseBodySnippet: result.responseSnippet,
        errorMessage: error,
        startedAt,
        completedAt: new Date(),
      },
    );

    if (status === 'DEAD_LETTERED') {
      await this.queue.deadLetter(delivery.id);
    } else if (delayMs !== null) {
      throw new RetryableDeliveryError(error ?? 'Delivery failed', delayMs);
    }
  }

  private async send(delivery: LoadedDelivery): Promise<SendResult> {
    const { event, endpoint } = delivery;
    const liveDemo = this.config.get('LIVE_DEMO_ENABLED', { infer: true });
    const production =
      this.config.get('NODE_ENV', { infer: true }) === 'production';
    const refused = (error: unknown): SendResult => ({
      error: error instanceof Error ? error.message : String(error),
      blocked: true,
      latencyMs: 0,
    });

    // The policy may have changed since the endpoint was registered.
    let secrets: string[];
    try {
      if (liveDemo) {
        await assertAllowedTargetUrl(endpoint.url, {
          liveDemo,
          production,
          sandboxBaseUrl: this.config.get('SANDBOX_BASE_URL', { infer: true }),
        });
      }
      secrets = this.decryptSecrets(endpoint);
    } catch (error: unknown) {
      return refused(error);
    }

    const body = JSON.stringify({
      id: event.id,
      type: event.eventType,
      createdAt: event.createdAt.toISOString(),
      data: event.payload,
    });
    const headers = this.signatures.buildHeaders(
      event.id,
      body,
      secrets,
      Math.floor(Date.now() / 1000),
    );

    return sendWebhook({
      url: endpoint.url,
      body,
      headers: { ...headers, 'X-Webhook-Endpoint-Id': endpoint.id },
      timeoutMs: endpoint.timeoutMs,
      isAddressAllowed: production && !liveDemo ? isPublicAddress : undefined,
    });
  }

  private decryptSecrets(endpoint: WebhookEndpoint): string[] {
    const { previousSecret, previousSecretExpiresAt } = endpoint;
    return activeSecrets(
      {
        current: this.cipher.decrypt(endpoint.secret),
        previous: previousSecret ? this.cipher.decrypt(previousSecret) : null,
        previousExpiresAt: previousSecretExpiresAt,
      },
      new Date(),
    );
  }

  private async close(delivery: Delivery, reason: string): Promise<void> {
    await this.record(delivery, {
      status: 'FAILED',
      lastError: reason,
      nextAttemptAt: null,
    });
  }

  private async record(
    delivery: Delivery,
    resolution: Resolution,
    attempt?: {
      attemptNumber: number;
      status: DeliveryStatus;
      httpStatusCode?: number;
      latencyMs: number;
      responseBodySnippet?: string;
      errorMessage: string | null;
      startedAt: Date;
      completedAt: Date;
    },
  ): Promise<void> {
    const { id, eventId } = delivery;
    await this.prisma.$transaction(async (tx) => {
      // Serialises status updates of sibling deliveries of the same event.
      await tx.$queryRaw`SELECT id FROM "WebhookEvent" WHERE id = ${eventId}::uuid FOR UPDATE`;
      if (attempt) {
        await tx.deliveryAttempt.create({
          data: { ...attempt, deliveryId: id },
        });
      }
      await tx.delivery.update({
        where: { id },
        data: { ...resolution, attemptCount: attempt?.attemptNumber },
      });
      const siblings = await tx.delivery.findMany({
        where: { eventId },
        select: { status: true, attemptCount: true },
      });
      await tx.webhookEvent.update({
        where: { id: eventId },
        data: { status: deriveEventStatus(siblings) },
      });
    }, RECORD_TRANSACTION);
  }
}
