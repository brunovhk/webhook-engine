import {
  activeSecrets,
  generateSigningSecret,
  SignatureService,
} from './signature.service';

describe('SignatureService', () => {
  const service = new SignatureService();
  const payload = JSON.stringify({ orderId: 42 });
  const now = 1_700_000_000;
  const current = generateSigningSecret();
  const previous = generateSigningSecret();

  const sign = (secrets: string[]): string =>
    service.buildHeaders('evt_1', payload, secrets, now)['X-Webhook-Signature'];

  it('builds the delivery headers', () => {
    const headers = service.buildHeaders('evt_1', payload, [current], now);

    expect(headers['X-Webhook-Id']).toBe('evt_1');
    expect(headers['X-Webhook-Timestamp']).toBe(String(now));
    expect(headers['X-Webhook-Signature']).toMatch(
      new RegExp(`^t=${now},v1=[0-9a-f]{64}$`),
    );
  });

  it('accepts either secret during a rotation window', () => {
    const header = sign([current, previous]);

    for (const secret of [current, previous]) {
      expect(service.verify({ payload, header, secret, nowSeconds: now })).toBe(
        true,
      );
    }
  });

  it.each([
    ['a tampered payload', { payload: '{"orderId":43}' }],
    ['another secret', { secret: previous }],
    ['an expired timestamp', { nowSeconds: now + 301 }],
    ['a timestamp from the future', { nowSeconds: now - 301 }],
    ['a header without timestamp', { header: 'v1=abcd' }],
    ['a truncated signature', { header: `t=${now},v1=abcd` }],
  ])('rejects %s', (_, override) => {
    const input = {
      payload,
      header: sign([current]),
      secret: current,
      nowSeconds: now,
      ...override,
    };

    expect(service.verify(input)).toBe(false);
  });

  it('drops the previous secret once it expires', () => {
    const state = {
      current,
      previous,
      previousExpiresAt: new Date(now * 1000),
    };

    expect(activeSecrets(state, new Date(now * 1000 - 1))).toEqual([
      current,
      previous,
    ]);
    expect(activeSecrets(state, new Date(now * 1000))).toEqual([current]);
  });

  it('generates unique prefixed secrets', () => {
    expect(current).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(current).not.toBe(previous);
  });
});
