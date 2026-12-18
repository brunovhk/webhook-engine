import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

export const SANDBOX_PATHS = ['ok', 'flaky', 'always-fail', 'slow'].map(
  (name) => `/sandbox/receiver/${name}`,
);

export type ResolveHost = (hostname: string) => Promise<string[]>;

export interface UrlPolicyOptions {
  liveDemo: boolean;
  production: boolean;
  sandboxBaseUrl: string;
  resolveHost?: ResolveHost;
}

export class UrlPolicyError extends Error {}

const blockedIpv4 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockedIpv4.addSubnet(network, prefix, 'ipv4');
}

// IPv6 is allow-listed: only global unicast, minus its special-purpose ranges.
const globalIpv6 = new BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');
const specialIpv6 = new BlockList();
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  specialIpv6.addSubnet(network, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !blockedIpv4.check(address, 'ipv4');
    case 6:
      return (
        globalIpv6.check(address, 'ipv6') && !specialIpv6.check(address, 'ipv6')
      );
    default:
      return false;
  }
}

const resolveWithDns: ResolveHost = async (hostname) =>
  (await lookup(hostname, { all: true })).map((entry) => entry.address);

export async function assertAllowedTargetUrl(
  value: string,
  options: UrlPolicyOptions,
): Promise<void> {
  const url = URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new UrlPolicyError('url must be an absolute http(s) URL');
  }
  if (url.username || url.password) {
    throw new UrlPolicyError('url must not contain credentials');
  }

  if (options.liveDemo) {
    const sandbox = new URL(options.sandboxBaseUrl).origin;
    if (url.origin !== sandbox || !SANDBOX_PATHS.includes(url.pathname)) {
      throw new UrlPolicyError(
        `In live demo mode, url must be one of: ${SANDBOX_PATHS.map(
          (path) => `${sandbox}${path}`,
        ).join(', ')}`,
      );
    }
    return;
  }

  if (!options.production) {
    return;
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(hostname)
    ? [hostname]
    : await (options.resolveHost ?? resolveWithDns)(hostname).catch(() => []);
  if (addresses.length === 0) {
    throw new UrlPolicyError('url host could not be resolved');
  }
  if (!addresses.every(isPublicAddress)) {
    throw new UrlPolicyError('url must point to a public address');
  }
}
