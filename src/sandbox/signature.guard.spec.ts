import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import {
  generateSigningSecret,
  SignatureService,
} from '../signing/signature.service';
import { SignatureGuard } from './signature.guard';

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

const endpointId = '7b0c5c3e-4a1f-4f57-9f3a-2f0b7c9a1d11';

describe('SandboxSignatureGuard', () => {
  const signatures = new SignatureService();
  const current = generateSigningSecret();
  const previous = generateSigningSecret();
  const body = JSON.stringify({ id: 'evt_1' });
  let endpoint: Record<string, unknown> | null;

  const guard = new SignatureGuard(
    {
      webhookEndpoint: { findUnique: () => Promise.resolve(endpoint) },
    } as unknown as PrismaService,
    { decrypt: (value: string) => value } as unknown as SecretCipher,
    signatures,
  );

  const sign = (
    secret: string,
    seconds = Math.floor(Date.now() / 1000),
  ): string =>
    signatures.buildHeaders('evt_1', body, [secret], seconds)[
      'X-Webhook-Signature'
    ];

  const run = (
    headers: Record<string, string | undefined>,
    rawBody: string | undefined = body,
  ): Promise<boolean> => {
    const request = {
      header: (name: string) => headers[name],
      rawBody: rawBody === undefined ? undefined : Buffer.from(rawBody),
    };
    return guard.canActivate({
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext);
  };
  const headers = (signature: string): Record<string, string | undefined> => ({
    'x-webhook-endpoint-id': endpointId,
    'x-webhook-signature': signature,
  });

  beforeEach(() => {
    endpoint = {
      secret: current,
      previousSecret: null,
      previousSecretExpiresAt: null,
    };
  });

  it('accepts a payload signed with the current secret', async () => {
    await expect(run(headers(sign(current)))).resolves.toBe(true);
  });

  it('accepts the previous secret until its grace period ends', async () => {
    endpoint = {
      secret: current,
      previousSecret: previous,
      previousSecretExpiresAt: new Date(Date.now() + 60_000),
    };
    await expect(run(headers(sign(previous)))).resolves.toBe(true);

    endpoint = { ...endpoint, previousSecretExpiresAt: new Date(0) };
    await expect(run(headers(sign(previous)))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it.each([
    ['a wrong secret', () => headers(sign(previous)), body],
    ['a tampered body', () => headers(sign(current)), '{"id":"evt_2"}'],
    [
      'an old timestamp',
      () => headers(sign(current, Math.floor(Date.now() / 1000) - 3600)),
      body,
    ],
    ['no signature', () => ({ 'x-webhook-endpoint-id': endpointId }), body],
    ['no endpoint id', () => ({ 'x-webhook-signature': sign(current) }), body],
    [
      'a malformed endpoint id',
      () => ({ ...headers(sign(current)), 'x-webhook-endpoint-id': 'nope' }),
      body,
    ],
    ['no body', () => headers(sign(current)), ''],
  ])('rejects %s', async (_name, build, rawBody) => {
    await expect(run(build(), rawBody)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects an unknown endpoint', async () => {
    endpoint = null;

    await expect(run(headers(sign(current)))).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
