import { createHash, createHmac } from 'node:crypto';
import { deriveEventStatus } from '../delivery/domain/event-status';
import { DeliveryStatus, EventStatus } from '../generated/prisma/enums';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * The moment the history is counted back from. Rounded down to the hour, so the
 * data is the same for every run within the hour, and always recent enough for
 * the default 24 hour metrics window to show it.
 */
export function seedEpoch(now: Date): Date {
  return new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
}

export interface SeedEndpoint {
  id: string;
  /** The sandbox receiver it points to, which also names its secret. */
  receiver: 'ok' | 'flaky' | 'always-fail';
  url: string;
  description: string;
  eventTypes: string[];
  secret: string;
}

export interface SeedAttempt {
  id: string;
  attemptNumber: number;
  status: 'SUCCESS' | 'FAILED';
  httpStatusCode: number;
  latencyMs: number;
  responseBodySnippet: string;
  errorMessage: string | null;
  startedAt: Date;
  completedAt: Date;
}

export interface SeedDelivery {
  id: string;
  endpointId: string;
  status: DeliveryStatus;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
  attempts: SeedAttempt[];
}

export interface SeedEvent {
  id: string;
  eventType: string;
  payload: Record<string, string | number | boolean>;
  status: EventStatus;
  createdAt: Date;
  deliveries: SeedDelivery[];
}

export interface DemoData {
  endpoints: SeedEndpoint[];
  events: SeedEvent[];
}

/** A stable UUID for a label, so that every run addresses the same rows. */
export function seedId(namespace: string, label: string): string {
  const bytes = createHash('sha256')
    .update(`${namespace}:${label}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

/**
 * A signing secret that is the same on every run of one installation and
 * different between installations, so that no secret is kept in the repository.
 */
export function deriveSecret(key: Buffer, label: string): string {
  const digest = createHmac('sha256', key)
    .update(`demo-endpoint-secret:${label}`)
    .digest('base64url');
  return `whsec_${digest}`;
}

interface AttemptPlan {
  statusCode: number;
  latencyMs: number;
  snippet: string;
}

const OK: AttemptPlan = { statusCode: 200, latencyMs: 12, snippet: 'ok' };
const FAIL: AttemptPlan = {
  statusCode: 500,
  latencyMs: 8,
  snippet: 'Simulated failure',
};

export function buildDemoData(
  namespace: string,
  sandboxBaseUrl: string,
  secretKey: Buffer,
  epoch: Date,
): DemoData {
  const at = (minutesBefore: number): Date =>
    new Date(epoch.getTime() - minutesBefore * MINUTE_MS);

  const endpoint = (
    receiver: SeedEndpoint['receiver'],
    description: string,
    eventTypes: string[],
  ): SeedEndpoint => ({
    id: seedId(namespace, `endpoint:${receiver}`),
    receiver,
    url: `${sandboxBaseUrl}/sandbox/receiver/${receiver}`,
    description,
    eventTypes,
    secret: deriveSecret(secretKey, receiver),
  });
  const ok = endpoint('ok', 'Always accepts the delivery', [
    'order.created',
    'invoice.paid',
  ]);
  const flaky = endpoint('flaky', 'Fails twice, then accepts', [
    'payment.captured',
  ]);
  const alwaysFail = endpoint('always-fail', 'Never accepts: feeds the DLQ', [
    'payment.failed',
    'invoice.paid',
  ]);

  const delivery = (
    eventKey: string,
    target: SeedEndpoint,
    startedMinutesBefore: number,
    plans: AttemptPlan[],
    exhausted: boolean,
  ): SeedDelivery => {
    const attempts = plans.map((plan, index): SeedAttempt => {
      const startedAt = at(startedMinutesBefore - index);
      const success = plan.statusCode < 300;
      return {
        id: seedId(
          namespace,
          `attempt:${eventKey}:${target.receiver}:${index + 1}`,
        ),
        attemptNumber: index + 1,
        status: success ? 'SUCCESS' : 'FAILED',
        httpStatusCode: plan.statusCode,
        latencyMs: plan.latencyMs,
        responseBodySnippet: plan.snippet,
        errorMessage: success ? null : `HTTP ${plan.statusCode}`,
        startedAt,
        completedAt: new Date(startedAt.getTime() + plan.latencyMs),
      };
    });
    const last = attempts.at(-1);
    const succeeded = last?.status === 'SUCCESS';
    return {
      id: seedId(namespace, `delivery:${eventKey}:${target.receiver}`),
      endpointId: target.id,
      status: succeeded ? 'SUCCESS' : exhausted ? 'DEAD_LETTERED' : 'PENDING',
      lastError: succeeded ? null : (last?.errorMessage ?? null),
      createdAt: at(startedMinutesBefore),
      updatedAt: last?.completedAt ?? at(startedMinutesBefore),
      attempts,
    };
  };

  const event = (
    key: string,
    eventType: string,
    payload: SeedEvent['payload'],
    minutesBefore: number,
    deliveries: SeedDelivery[],
  ): SeedEvent => ({
    id: seedId(namespace, `event:${key}`),
    eventType,
    payload,
    status: deriveEventStatus(
      deliveries.map(({ status, attempts }) => ({
        status,
        attemptCount: attempts.length,
      })),
    ),
    createdAt: at(minutesBefore),
    deliveries,
  });

  const events: SeedEvent[] = [];
  for (let n = 1; n <= 4; n += 1) {
    const key = `order-${n}`;
    events.push(
      event(
        key,
        'order.created',
        { orderId: 1000 + n, total: 20 * n },
        600 - n * 30,
        [delivery(key, ok, 600 - n * 30, [OK], false)],
      ),
    );
  }
  for (let n = 1; n <= 2; n += 1) {
    const key = `payment-${n}`;
    events.push(
      event(
        key,
        'payment.captured',
        { paymentId: 2000 + n, amount: 49.9 * n },
        400 - n * 30,
        [delivery(key, flaky, 400 - n * 30, [FAIL, FAIL, OK], false)],
      ),
    );
  }
  for (let n = 1; n <= 3; n += 1) {
    const key = `failed-${n}`;
    events.push(
      event(
        key,
        'payment.failed',
        { paymentId: 3000 + n, reason: 'card_declined' },
        200 - n * 30,
        [
          delivery(
            key,
            alwaysFail,
            200 - n * 30,
            [FAIL, FAIL, FAIL, FAIL, FAIL],
            true,
          ),
        ],
      ),
    );
  }
  events.push(
    event('invoice-1', 'invoice.paid', { invoiceId: 4001, paid: true }, 60, [
      delivery('invoice-1', ok, 60, [OK], false),
      delivery(
        'invoice-1',
        alwaysFail,
        60,
        [FAIL, FAIL, FAIL, FAIL, FAIL],
        true,
      ),
    ]),
  );

  return { endpoints: [ok, flaky, alwaysFail], events };
}
