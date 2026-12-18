import { Logger } from '@nestjs/common';
import { DeliveryQueue } from '../delivery/delivery.queue';
import { PrismaService } from '../prisma/prisma.service';
import { ReplayService } from './replay.service';

describe('ReplayService', () => {
  const calls: string[] = [];
  const never = (): Promise<void> => new Promise(() => undefined);
  const tx = {
    $queryRaw: () => Promise.resolve([]),
    delivery: {
      findMany: () =>
        Promise.resolve([
          { id: 'delivery-1', attemptCount: 3, retryBase: 0, status: 'X' },
        ]),
      update: () => Promise.resolve(),
    },
    webhookEvent: { update: () => Promise.resolve() },
  };
  const prisma = {
    delivery: {
      findMany: () =>
        Promise.resolve([{ id: 'delivery-1', eventId: 'event-1' }]),
      count: () => {
        calls.push('count');
        return Promise.resolve(0);
      },
    },
    $transaction: (work: unknown) =>
      typeof work === 'function'
        ? (work as (client: typeof tx) => Promise<unknown>)(tx)
        : Promise.all(work as Promise<unknown>[]),
  };
  const enqueue = jest.fn<Promise<void>, [unknown]>();
  const removeDeadLetter = jest.fn<Promise<void>, [unknown]>();
  const service = new ReplayService(
    prisma as unknown as PrismaService,
    { enqueue, removeDeadLetter } as unknown as DeliveryQueue,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    calls.length = 0;
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    enqueue.mockImplementation(() => {
      calls.push('enqueue');
      return Promise.resolve();
    });
    removeDeadLetter.mockResolvedValue();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('answers even when the queue never does', async () => {
    jest.useFakeTimers();
    removeDeadLetter.mockImplementation(never);
    enqueue.mockImplementation(never);

    const result = service.replayDeadLetters('tenant', {});
    await jest.advanceTimersByTimeAsync(10_000);

    await expect(result).resolves.toMatchObject({ replayed: 1 });
  });

  it('counts what is left before the worker can change it', async () => {
    await service.replayDeadLetters('tenant', {});

    expect(calls).toEqual(['count', 'count', 'enqueue']);
  });
});
