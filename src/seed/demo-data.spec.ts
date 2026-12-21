import { randomBytes } from 'node:crypto';
import { deriveEventStatus } from '../delivery/domain/event-status';
import { buildDemoData, DemoData, deriveSecret, seedId } from './demo-data';

describe('demo data', () => {
  const key = randomBytes(32);
  const build = (namespace = 'tenant-a', secretKey = key): DemoData =>
    buildDemoData(namespace, 'http://api:3000', secretKey);

  it('is the same on every run', () => {
    expect(build()).toEqual(build());
  });

  it('uses valid, unique ids', () => {
    const data = build();
    const ids = [
      ...data.endpoints.map(({ id }) => id),
      ...data.events.flatMap((event) => [
        event.id,
        ...event.deliveries.flatMap((delivery) => [
          delivery.id,
          ...delivery.attempts.map(({ id }) => id),
        ]),
      ]),
    ];

    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
  });

  it('keeps tenants apart', () => {
    expect(seedId('tenant-a', 'x')).not.toBe(seedId('tenant-b', 'x'));
    expect(build('tenant-a').events[0]?.id).not.toBe(
      build('tenant-b').events[0]?.id,
    );
  });

  it('points the endpoints at the sandbox receivers', () => {
    expect(build().endpoints.map(({ url }) => url)).toEqual([
      'http://api:3000/sandbox/receiver/ok',
      'http://api:3000/sandbox/receiver/flaky',
      'http://api:3000/sandbox/receiver/always-fail',
    ]);
  });

  it('only delivers events to endpoints subscribed to them', () => {
    const data = build();
    for (const event of data.events) {
      for (const delivery of event.deliveries) {
        const endpoint = data.endpoints.find(
          ({ id }) => id === delivery.endpointId,
        );
        expect(endpoint?.eventTypes).toContain(event.eventType);
      }
    }
  });

  it('numbers attempts from 1 and keeps them in time order', () => {
    for (const { deliveries } of build().events) {
      for (const { attempts } of deliveries) {
        expect(attempts.map(({ attemptNumber }) => attemptNumber)).toEqual(
          attempts.map((_, index) => index + 1),
        );
        const starts = attempts.map(({ startedAt }) => startedAt.getTime());
        expect([...starts].sort((a, b) => a - b)).toEqual(starts);
      }
    }
  });

  it('derives each status from its deliveries', () => {
    for (const event of build().events) {
      expect(event.status).toBe(
        deriveEventStatus(
          event.deliveries.map(({ status, attempts }) => ({
            status,
            attemptCount: attempts.length,
          })),
        ),
      );
    }
  });

  it('leaves three dead-lettered deliveries to replay, plus one partial failure', () => {
    const events = build().events;
    const deadLettered = events
      .flatMap(({ deliveries }) => deliveries)
      .filter(({ status }) => status === 'DEAD_LETTERED');

    expect(deadLettered).toHaveLength(4);
    expect(deadLettered.every(({ attempts }) => attempts.length === 5)).toBe(
      true,
    );
    expect(
      deadLettered.every(({ lastError }) => lastError === 'HTTP 500'),
    ).toBe(true);
    expect(
      events.filter(({ status }) => status === 'PARTIALLY_FAILED'),
    ).toHaveLength(1);
    expect(events.filter(({ status }) => status === 'DELIVERED')).toHaveLength(
      6,
    );
  });

  it('shows a flaky endpoint recovering', () => {
    const flaky = build().events.find(
      ({ eventType }) => eventType === 'payment.captured',
    );

    expect(flaky?.deliveries[0]?.attempts.map(({ status }) => status)).toEqual([
      'FAILED',
      'FAILED',
      'SUCCESS',
    ]);
  });
});

describe('deriveSecret', () => {
  const key = randomBytes(32);

  it('is stable for one installation and label', () => {
    expect(deriveSecret(key, 'ok')).toBe(deriveSecret(key, 'ok'));
  });

  it('differs between labels and installations', () => {
    expect(deriveSecret(key, 'ok')).not.toBe(deriveSecret(key, 'flaky'));
    expect(deriveSecret(key, 'ok')).not.toBe(
      deriveSecret(randomBytes(32), 'ok'),
    );
  });

  it('looks like a signing secret and does not reveal the key', () => {
    const secret = deriveSecret(key, 'ok');

    expect(secret).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(secret).not.toContain(key.toString('hex'));
  });
});
