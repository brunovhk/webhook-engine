import { assertAllowedTargetUrl, UrlPolicyOptions } from './url-policy';

const base: UrlPolicyOptions = {
  liveDemo: false,
  production: true,
  sandboxBaseUrl: 'http://api:3000',
  resolveHost: () => Promise.resolve(['93.184.216.34']),
};

const check = (
  url: string,
  options: Partial<UrlPolicyOptions> = {},
): Promise<void> => assertAllowedTargetUrl(url, { ...base, ...options });

describe('assertAllowedTargetUrl', () => {
  it.each([
    'https://hooks.example.com/in',
    'http://93.184.216.34/in',
    'https://[2606:4700:4700::1111]/in',
  ])('allows the public target %s', async (url) => {
    await expect(check(url)).resolves.toBeUndefined();
  });

  it.each([
    'ftp://example.com',
    'not-a-url',
    'http://user:pw@example.com',
    'http://127.0.0.1',
    'http://2130706433',
    'http://10.1.2.3',
    'http://172.20.0.1',
    'http://192.168.0.10',
    'http://169.254.169.254/latest/meta-data',
    'http://0.0.0.0',
    'http://[::1]',
    'http://[::ffff:127.0.0.1]',
    'http://[fd00::1]',
    'http://[fe80::1]',
    'http://[64:ff9b::a00:1]',
  ])('blocks %s in production', async (url) => {
    await expect(check(url)).rejects.toThrow();
  });

  it('blocks a host when any resolved address is private', async () => {
    const resolveHost = (): Promise<string[]> =>
      Promise.resolve(['93.184.216.34', '10.0.0.1']);

    await expect(
      check('https://mixed.example.com', { resolveHost }),
    ).rejects.toThrow('public address');
  });

  it('blocks a host that does not resolve', async () => {
    const resolveHost = (): Promise<string[]> =>
      Promise.reject(new Error('ENOTFOUND'));

    await expect(
      check('https://missing.example.com', { resolveHost }),
    ).rejects.toThrow('could not be resolved');
  });

  it('resolves the host itself when no resolver is given', async () => {
    await expect(
      check('http://localhost/in', { resolveHost: undefined }),
    ).rejects.toThrow('public address');
  });

  it('allows local targets outside production', async () => {
    await expect(
      check('http://localhost:4000', { production: false }),
    ).resolves.toBeUndefined();
  });

  it('allows only sandbox receivers in live demo mode', async () => {
    const demo = { liveDemo: true };

    await expect(
      check('http://api:3000/sandbox/receiver/slow?delayMs=10', demo),
    ).resolves.toBeUndefined();
    for (const url of [
      'https://hooks.example.com/sandbox/receiver/ok',
      'http://api:3000/health',
      'http://api:3000/sandbox/receiver/ok/../../../health',
    ]) {
      await expect(check(url, demo)).rejects.toThrow('live demo');
    }
  });
});
