import { DeliveryStatus } from '../../generated/prisma/enums';
import { computeBackoffMs, MAX_BACKOFF_MS } from './backoff';
import { classifyResponse } from './classify';
import { deriveEventStatus } from './event-status';

describe('computeBackoffMs', () => {
  it('doubles on each attempt within the jitter bounds', () => {
    expect(computeBackoffMs(1, 2000, () => 0)).toBe(1000);
    expect(computeBackoffMs(1, 2000, () => 1)).toBe(2000);
    expect(computeBackoffMs(4, 2000, () => 1)).toBe(16000);
  });

  it('is capped', () => {
    expect(computeBackoffMs(30, 2000, () => 1)).toBe(MAX_BACKOFF_MS);
  });
});

describe('classifyResponse', () => {
  it.each([200, 201, 204])('treats %i as success', (statusCode) => {
    expect(classifyResponse({ statusCode })).toBe('success');
  });

  it.each([408, 429, 500, 502, 503])('retries %i', (statusCode) => {
    expect(classifyResponse({ statusCode })).toBe('retry');
  });

  it.each([301, 302, 400, 401, 404, 410, 422])(
    'does not retry %i',
    (statusCode) => {
      expect(classifyResponse({ statusCode })).toBe('fail');
    },
  );

  it('retries network errors but not blocked targets', () => {
    expect(classifyResponse({})).toBe('retry');
    expect(classifyResponse({ blocked: true })).toBe('fail');
  });
});

describe('deriveEventStatus', () => {
  const of = (...statuses: DeliveryStatus[]): string =>
    deriveEventStatus(statuses.map((status) => ({ status, attemptCount: 0 })));

  it.each([
    [[], 'DELIVERED'],
    [['PENDING', 'PENDING'], 'PENDING'],
    [['SUCCESS', 'PENDING'], 'PROCESSING'],
    [['SUCCESS', 'SUCCESS'], 'DELIVERED'],
    [['SUCCESS', 'DEAD_LETTERED'], 'PARTIALLY_FAILED'],
    [['FAILED', 'DEAD_LETTERED'], 'FAILED'],
  ] as const)('maps %j to %s', (statuses, expected) => {
    expect(of(...statuses)).toBe(expected);
  });

  it('is processing while a delivery is being retried', () => {
    expect(deriveEventStatus([{ status: 'PENDING', attemptCount: 1 }])).toBe(
      'PROCESSING',
    );
  });
});
