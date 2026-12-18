import { summarizeDeliveries } from './metrics';

describe('summarizeDeliveries', () => {
  it('computes rates over finished deliveries only', () => {
    expect(
      summarizeDeliveries([
        { status: 'SUCCESS', count: 3 },
        { status: 'DEAD_LETTERED', count: 1 },
        { status: 'PENDING', count: 6 },
      ]),
    ).toEqual({
      deliveries: {
        total: 10,
        succeeded: 3,
        failed: 0,
        deadLettered: 1,
        pending: 6,
      },
      successRate: 0.75,
      failureRate: 0.25,
    });
  });

  it('has no rates before anything finishes', () => {
    expect(summarizeDeliveries([])).toMatchObject({
      successRate: null,
      failureRate: null,
    });
  });
});
