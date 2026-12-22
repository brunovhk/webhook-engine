import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { transpileModule, ModuleKind } from 'typescript';
import { generateSigningSecret, SignatureService } from './signature.service';

type Verify = (rawBody: string, header: string, secret: string) => boolean;

// The consumer example in the README must keep working, so it is run as written.
function loadReadmeSnippet(): Verify {
  const readme = readFileSync(join(__dirname, '../../README.md'), 'utf8');
  const block =
    /<!-- verify:start -->\s*```ts\n([\s\S]*?)```\s*<!-- verify:end -->/.exec(
      readme,
    )?.[1];
  if (!block) {
    throw new Error('README.md has no verify snippet between its markers');
  }
  const { outputText } = transpileModule(block, {
    compilerOptions: { module: ModuleKind.CommonJS },
  });
  const module = { exports: {} as { verifyWebhook?: Verify } };
  runInNewContext(outputText, {
    module,
    exports: module.exports,
    require: (name: string): unknown => {
      if (name !== 'node:crypto') {
        throw new Error(`The snippet should not need ${name}`);
      }
      return jest.requireActual('node:crypto');
    },
    Buffer,
    Math,
    Number,
    Date,
  });
  if (!module.exports.verifyWebhook) {
    throw new Error('The snippet does not export verifyWebhook');
  }
  return module.exports.verifyWebhook;
}

describe('README webhook verification snippet', () => {
  const verifyWebhook = loadReadmeSnippet();
  const signatures = new SignatureService();
  const body = JSON.stringify({ id: 'evt_1', type: 'order.created' });
  const secret = generateSigningSecret();
  const now = Math.floor(Date.now() / 1000);
  const sign = (secrets: string[], seconds = now): string =>
    signatures.buildHeaders('evt_1', body, secrets, seconds)[
      'X-Webhook-Signature'
    ];

  it('accepts a delivery signed by the engine', () => {
    expect(verifyWebhook(body, sign([secret]), secret)).toBe(true);
  });

  it('accepts either secret while one is being rotated', () => {
    const previous = generateSigningSecret();
    const header = sign([secret, previous]);

    expect(verifyWebhook(body, header, secret)).toBe(true);
    expect(verifyWebhook(body, header, previous)).toBe(true);
  });

  it.each([
    [
      'a tampered body',
      () => verifyWebhook('{"id":"evt_2"}', sign([secret]), secret),
    ],
    [
      'another secret',
      () => verifyWebhook(body, sign([secret]), generateSigningSecret()),
    ],
    [
      'an old timestamp',
      () => verifyWebhook(body, sign([secret], now - 3600), secret),
    ],
    [
      'a future timestamp',
      () => verifyWebhook(body, sign([secret], now + 3600), secret),
    ],
    ['a missing signature', () => verifyWebhook(body, `t=${now}`, secret)],
    ['a malformed header', () => verifyWebhook(body, 'nonsense', secret)],
    [
      'a short signature',
      () => verifyWebhook(body, `t=${now},v1=abcd`, secret),
    ],
  ])('rejects %s', (_name, check) => {
    expect(check()).toBe(false);
  });

  it('agrees with the engine on every case it checks', () => {
    const header = sign([secret]);

    expect(verifyWebhook(body, header, secret)).toBe(
      signatures.verify({ payload: body, header, secret, nowSeconds: now }),
    );
  });
});
