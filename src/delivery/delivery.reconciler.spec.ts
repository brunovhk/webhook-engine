import { PrismaService } from '../prisma/prisma.service';
import { DeliveryQueue, QueuedDelivery } from './delivery.queue';
import {
  DeliveryReconciler,
  RECONCILE_INTERVAL_MS,
} from './delivery.reconciler';

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

describe('DeliveryReconciler', () => {
  const findMany = jest.fn<Promise<QueuedDelivery[]>, [unknown]>();
  const enqueue = jest.fn<Promise<void>, [readonly QueuedDelivery[]]>();
  const reconciler = new DeliveryReconciler(
    { delivery: { findMany } } as unknown as PrismaService,
    { enqueue } as unknown as DeliveryQueue,
  );
  const page = (from: number, size: number): QueuedDelivery[] =>
    Array.from({ length: size }, (_, index) => ({
      id: `d${String(from + index).padStart(4, '0')}`,
      retryBase: 0,
    }));

  beforeEach(() => {
    jest.resetAllMocks();
    enqueue.mockResolvedValue();
  });

  afterEach(() => jest.useRealTimers());

  it('only looks at pending deliveries that have been idle', async () => {
    findMany.mockResolvedValue([]);
    const now = new Date('2026-01-01T00:00:00Z');

    await reconciler.reconcile(now);

    const cutoff = new Date(now.getTime() - RECONCILE_INTERVAL_MS);
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { status: 'PENDING', updatedAt: { lt: cutoff } },
    });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('queues what it finds, with the retry budget', async () => {
    findMany.mockResolvedValue([{ id: 'd1', retryBase: 3 }]);

    await reconciler.reconcile();

    expect(enqueue).toHaveBeenCalledWith([{ id: 'd1', retryBase: 3 }]);
  });

  it('works through a large backlog page by page', async () => {
    findMany
      .mockResolvedValueOnce(page(0, 500))
      .mockResolvedValueOnce(page(500, 3));

    await reconciler.reconcile();

    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[1]?.[0]).toMatchObject({
      where: { id: { gt: 'd0499' } },
    });
  });

  it('keeps running on a timer and stops on shutdown', () => {
    jest.useFakeTimers();
    findMany.mockResolvedValue([]);

    reconciler.onApplicationBootstrap();
    jest.advanceTimersByTime(RECONCILE_INTERVAL_MS * 2);
    reconciler.onModuleDestroy();
    jest.advanceTimersByTime(RECONCILE_INTERVAL_MS * 2);

    expect(findMany).toHaveBeenCalledTimes(2);
  });
});

describe('DeliveryReconciler schedule', () => {
  const findMany = jest.fn<Promise<QueuedDelivery[]>, [unknown]>();
  const enqueue = jest.fn<Promise<void>, [readonly QueuedDelivery[]]>();
  const reconciler = new DeliveryReconciler(
    { delivery: { findMany } } as unknown as PrismaService,
    { enqueue } as unknown as DeliveryQueue,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    reconciler.onModuleDestroy();
    jest.useRealTimers();
  });

  it('reconciles on every interval until the module is destroyed', async () => {
    findMany.mockResolvedValue([]);

    reconciler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS * 2);
    expect(findMany).toHaveBeenCalledTimes(2);

    reconciler.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS * 2);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('survives a failed run and tries again on the next interval', async () => {
    findMany.mockRejectedValueOnce(new Error('database is down'));
    findMany.mockResolvedValue([]);

    reconciler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS * 2);

    expect(findMany).toHaveBeenCalledTimes(2);
  });
});
