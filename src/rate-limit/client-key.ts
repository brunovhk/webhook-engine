import { isIPv6 } from 'node:net';

const IPV4_MAPPED = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;
const IPV4_MAPPED_HEX =
  /^(?:::|(?:0{1,4}:){5})ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i;

function dotted(high: string, low: string): string {
  const value = (parseInt(high, 16) << 16) | parseInt(low, 16);
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.');
}

// An embedded IPv4 tail ("::1.2.3.4") stands for the last two groups.
function toGroups(address: string): number[] {
  const tail = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  const text = tail
    ? address.replace(
        tail[0],
        [
          (Number(tail[1]) << 8) | Number(tail[2]),
          (Number(tail[3]) << 8) | Number(tail[4]),
        ]
          .map((group) => group.toString(16))
          .join(':'),
      )
    : address;
  const [head = '', rest] = text.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = rest === undefined || rest === '' ? [] : rest.split(':');
  const zeros = rest === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array<string>(zeros).fill('0'), ...right].map((group) =>
    parseInt(group, 16),
  );
}

/**
 * The identity used to rate limit a client. A single IPv6 host usually owns a
 * whole /64 network, so counting addresses would let it rotate past a limit.
 */
export function clientKey(ip: string | undefined): string {
  if (!ip) {
    return 'unknown';
  }
  const address = ip.split('%')[0] ?? ip;
  const mapped = IPV4_MAPPED.exec(address)?.[1];
  if (mapped) {
    return mapped;
  }
  const hex = IPV4_MAPPED_HEX.exec(address);
  if (hex?.[1] && hex[2]) {
    return dotted(hex[1], hex[2]);
  }
  if (!isIPv6(address)) {
    return address;
  }
  const network = toGroups(address)
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':');
  return `${network}::/64`;
}
