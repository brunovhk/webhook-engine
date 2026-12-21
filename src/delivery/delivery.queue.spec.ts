import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Env } from '../config/env';
import { DeliveryJob, DeliveryQueue, jobId } from './delivery.queue';

describe('DeliveryQueue', () => {
  it('gives every replay its own job id', async () => {
    const addBulk = jest.fn<
      Promise<void>,
      [{ data: unknown; opts: { jobId: string } }[]]
    >();
    const queue = new DeliveryQueue(
      { addBulk } as unknown as Queue<DeliveryJob>,
      {} as unknown as Queue<DeliveryJob>,
      new ConfigService<Env, true>({ DELIVERY_MAX_ATTEMPTS: 3 }),
    );

    await queue.enqueue([
      { id: 'a', retryBase: 0 },
      { id: 'a', retryBase: 3 },
    ]);

    expect(addBulk.mock.calls[0]?.[0].map((job) => job.opts.jobId)).toEqual([
      'a',
      'a-r3',
    ]);
    expect(addBulk.mock.calls[0]?.[0].map((job) => job.data)).toEqual([
      { deliveryId: 'a', retryBase: 0 },
      { deliveryId: 'a', retryBase: 3 },
    ]);
    expect(jobId({ id: 'a', retryBase: 3 })).not.toContain(':');
  });
});
