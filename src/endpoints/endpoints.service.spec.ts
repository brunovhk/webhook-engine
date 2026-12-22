import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { EndpointsService } from './endpoints.service';

describe('EndpointsService', () => {
  const findFirst = jest.fn<Promise<unknown>, [unknown]>();
  const update = jest.fn<Promise<unknown>, [unknown]>();
  const updateManyAndReturn = jest.fn<Promise<unknown[]>, [unknown]>();

  const build = (env: Partial<Env>): EndpointsService =>
    new EndpointsService(
      {
        webhookEndpoint: { findFirst, update, updateManyAndReturn },
      } as unknown as PrismaService,
      { encrypt: (value: string) => `enc:${value}` } as unknown as SecretCipher,
      new ConfigService<Env, true>({
        NODE_ENV: 'production',
        LIVE_DEMO_ENABLED: false,
        SANDBOX_BASE_URL: 'http://api:3000',
        ...env,
      }),
    );

  const current = {
    id: 'endpoint-1',
    secret: 'enc:old',
    rateLimitMax: null,
    rateLimitWindowMs: null,
  };

  beforeEach(() => {
    jest.resetAllMocks();
    findFirst.mockResolvedValue(current);
  });

  it('refuses to point an endpoint at a private address', async () => {
    await expect(
      build({}).update('tenant-1', 'endpoint-1', { url: 'http://10.0.0.1/in' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('does not hide an unexpected failure while checking the url', async () => {
    const service = build({
      LIVE_DEMO_ENABLED: true,
      SANDBOX_BASE_URL: 'not a url',
    });

    const failure: unknown = await service
      .update('tenant-1', 'endpoint-1', {
        url: 'http://api:3000/sandbox/receiver/ok',
      })
      .catch((error: unknown) => error);

    expect(failure).not.toBeInstanceOf(BadRequestException);
    expect(failure).toMatchObject({
      name: 'TypeError',
      message: 'Invalid URL',
    });
  });

  it('answers 409 when the secret was rotated at the same time', async () => {
    updateManyAndReturn.mockResolvedValue([]);

    await expect(
      build({}).rotateSecret('tenant-1', 'endpoint-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
