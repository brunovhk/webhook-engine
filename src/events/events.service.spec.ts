import { ConflictException, Logger } from '@nestjs/common';
import { DeliveryQueue } from '../delivery/delivery.queue';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from './events.service';

describe('EventsService idempotency', () => {
  const findUnique = jest.fn<Promise<unknown>, [unknown]>();
  const create = jest.fn<Promise<unknown>, [unknown]>();
  const enqueue = jest.fn<Promise<void>, [unknown]>();
  const service = new EventsService(
    {
      webhookEvent: { findUnique, create },
      webhookEndpoint: {
        findMany: () => Promise.resolve([{ id: 'endpoint-1' }]),
      },
    } as unknown as PrismaService,
    { enqueue } as unknown as DeliveryQueue,
  );
  const dto = { eventType: 'order.created', payload: { a: 1, b: [2] } };
  const stored = {
    id: 'event-1',
    eventType: 'order.created',
    payload: { b: [2], a: 1 },
    status: 'PENDING',
    _count: { deliveries: 1 },
  };

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({
      ...stored,
      deliveries: [{ id: 'delivery-1', retryBase: 0 }],
    });
    enqueue.mockResolvedValue();
  });

  it('fans out a new event', async () => {
    await expect(service.ingest('t', dto, 'key')).resolves.toMatchObject({
      replayed: false,
    });
    expect(enqueue).toHaveBeenCalledWith([{ id: 'delivery-1', retryBase: 0 }]);
  });

  it('replays an identical request regardless of key order', async () => {
    findUnique.mockResolvedValue(stored);

    await expect(service.ingest('t', dto, 'key')).resolves.toMatchObject({
      replayed: true,
      event: { id: 'event-1' },
    });
    expect(create).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('rejects the same key with a different payload', async () => {
    findUnique.mockResolvedValue(stored);

    await expect(
      service.ingest('t', { ...dto, payload: { a: 2 } }, 'key'),
    ).rejects.toThrow(ConflictException);
  });

  it('replays after losing a concurrent insert', async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(stored);
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(service.ingest('t', dto, 'key')).resolves.toMatchObject({
      replayed: true,
    });
  });

  it('accepts the event even if the queue is unavailable', async () => {
    enqueue.mockRejectedValue(new Error('redis down'));

    await expect(service.ingest('t', dto)).resolves.toMatchObject({
      replayed: false,
    });
  });
});
