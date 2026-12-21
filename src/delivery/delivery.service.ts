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
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { activeSecrets, SignatureService } from '../signing/signature.service';
import { DeliveryQueue } from './delivery.queue';
import { computeBackoffMs } from './domain/backoff';
import { classifyResponse } from './domain/classify';
import {
  lockEvent,
  RECORD_TRANSACTION,
  refreshEventStatus,
} from './event-status.store';
import { SendResult, sendWebhook } from './http-delivery';

type LoadedDelivery = Delivery & {
  event: WebhookEvent;
  endpoint: WebhookEndpoint;
};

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

/** The endpoint's rate limit was hit: postpone without using an attempt. */
export class ThrottledDeliveryError extends Error {
  constructor(readonly delayMs: number) {
    super('Endpoint rate limit reached');
  }
}

// A job woken later than this after its slot (a stopped or overloaded worker)
// is overdue: if the send window refuses it, it books a new slot.
const MAX_SLOT_LATENESS_MS = 1000;

@Injectable()
export class DeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipher,
    private readonly signatures: SignatureService,
    private readonly queue: DeliveryQueue,
    private readonly config: ConfigService<Env, true>,
    private readonly limiter: RateLimiterService,
  ) {}

  /**
   * Makes one delivery attempt. Throws `RetryableDeliveryError` when the job
   * must be retried and `ThrottledDeliveryError` when it must be postponed.
   * Delivery is at-least-once. `slotAt` is the reserved rate limit slot and
   * `retryBase` the retry budget the job was queued for.
   */
  async deliver(
    deliveryId: string,
    { slotAt, retryBase }: { slotAt?: number; retryBase?: number } = {},
  ): Promise<void> {
    const delivery = await this.prisma.delivery.findUnique({
      where: { id: deliveryId },
      include: { event: true, endpoint: true },
    });
    if (!delivery) {
      return;
    }
    // A replay queued a new job, so this one must not send as well.
    if (retryBase !== undefined && retryBase !== delivery.retryBase) {
      return;
    }
    if (delivery.status === 'DEAD_LETTERED') {
      // A previous run may have stopped before reaching the DLQ.
      await this.queue.deadLetter(delivery);
      return;
    }
    if (delivery.status !== 'PENDING') {
      return;
    }
    if (delivery.endpoint.deletedAt || !delivery.endpoint.isActive) {
      await this.close(delivery, 'Endpoint is disabled or deleted');
      return;
    }

    await this.throttle(delivery, slotAt);

    const startedAt = new Date();
    const result = await this.send(delivery);
    const attemptNumber = delivery.attemptCount + 1;
    const outcome = classifyResponse(result);
    // A replay starts a new budget while the numbering keeps going.
    const budgetUsed = attemptNumber - delivery.retryBase;
    const exhausted =
      budgetUsed >= this.config.get('DELIVERY_MAX_ATTEMPTS', { infer: true });
    const error =
      outcome === 'success'
        ? null
        : (result.error ?? `HTTP ${result.statusCode}`);

    const delayMs =
      outcome === 'retry' && !exhausted
        ? computeBackoffMs(
            budgetUsed,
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
      await this.queue.deadLetter(delivery);
    } else if (delayMs !== null) {
      throw new RetryableDeliveryError(error ?? 'Delivery failed', delayMs);
    }
  }

  // Two windows: reservations spread a backlog out, and the send window is what
  // actually enforces the limit, even when jobs wake later than planned.
  private async throttle(
    { id, endpoint }: LoadedDelivery,
    slotAt?: number,
  ): Promise<void> {
    const { rateLimitMax, rateLimitWindowMs } = endpoint;
    if (rateLimitMax === null || rateLimitWindowMs === null) {
      return;
    }
    // The schedule restarts when the settings change. What was sent does not.
    const book = (): Promise<number> =>
      this.limiter.reserve(
        `endpoint:${endpoint.id}:${rateLimitMax}:${rateLimitWindowMs}:schedule`,
        rateLimitMax,
        rateLimitWindowMs,
        id,
      );
    const late =
      slotAt !== undefined &&
      Date.now() - slotAt > Math.min(MAX_SLOT_LATENESS_MS, rateLimitWindowMs);

    let delayMs = slotAt === undefined ? await book() : 0;
    if (delayMs === 0) {
      delayMs = await this.limiter.consume(
        `endpoint:${endpoint.id}:sent`,
        rateLimitMax,
        rateLimitWindowMs,
      );
      // A refused job takes a new place if it is overdue, or if the window is
      // far from free (a lowered limit, say), so jobs do not retry together.
      if (delayMs > 0 && (late || delayMs > rateLimitWindowMs / 2)) {
        delayMs = Math.max(delayMs, await book());
      }
    }
    if (delayMs === 0) {
      return;
    }
    await this.prisma.delivery.update({
      where: { id },
      data: { nextAttemptAt: new Date(Date.now() + delayMs) },
    });
    throw new ThrottledDeliveryError(delayMs);
  }

  private async send(delivery: LoadedDelivery): Promise<SendResult> {
    const { event, endpoint } = delivery;
    const liveDemo = this.config.get('LIVE_DEMO_ENABLED', { infer: true });
    const production =
      this.config.get('NODE_ENV', { infer: true }) === 'production';
    const refused = (error: unknown): SendResult => ({
      error: error instanceof Error ? error.message : String(error),
      blocked: true,
      // Nothing was sent, so there is no latency to average.
      latencyMs: null,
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
      latencyMs: number | null;
      responseBodySnippet?: string;
      errorMessage: string | null;
      startedAt: Date;
      completedAt: Date;
    },
  ): Promise<void> {
    const { id, eventId } = delivery;
    await this.prisma.$transaction(async (tx) => {
      await lockEvent(tx, eventId);
      if (attempt) {
        await tx.deliveryAttempt.create({
          data: { ...attempt, deliveryId: id },
        });
      }
      await tx.delivery.update({
        where: { id },
        data: { ...resolution, attemptCount: attempt?.attemptNumber },
      });
      await refreshEventStatus(tx, eventId);
    }, RECORD_TRANSACTION);
  }
}
