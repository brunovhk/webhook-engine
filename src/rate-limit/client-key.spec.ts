import { clientKey } from './client-key';

describe('clientKey', () => {
  it('keeps an IPv4 address as it is', () => {
    expect(clientKey('203.0.113.9')).toBe('203.0.113.9');
  });

  it('treats an IPv4-mapped IPv6 address as IPv4', () => {
    expect(clientKey('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(clientKey('::FFFF:203.0.113.9')).toBe('203.0.113.9');
  });

  it('reads the hexadecimal form of an IPv4-mapped address too', () => {
    expect(clientKey('::ffff:c000:201')).toBe('192.0.2.1');
    expect(clientKey('::ffff:c633:6407')).toBe('198.51.100.7');
    expect(clientKey('0:0:0:0:0:ffff:c000:201')).toBe('192.0.2.1');
  });

  it('groups IPv6 clients by their /64 network', () => {
    const first = clientKey('2001:db8:abcd:12:1111:2222:3333:4444');
    const second = clientKey('2001:db8:abcd:12:ffff:eeee:dddd:cccc');

    expect(first).toBe('2001:db8:abcd:12::/64');
    expect(second).toBe(first);
  });

  it('keeps different /64 networks apart', () => {
    expect(clientKey('2001:db8:abcd:12::1')).not.toBe(
      clientKey('2001:db8:abcd:13::1'),
    );
  });

  it.each([
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['2001:0db8:0000:0000:0000:0000:0000:0001', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['2001:db8:1:2:3:4:1.2.3.4', '2001:db8:1:2::/64'],
  ])('normalises %s', (address, expected) => {
    expect(clientKey(address)).toBe(expected);
  });

  it('does not let one notation split a network in two', () => {
    expect(clientKey('2001:DB8::5')).toBe(clientKey('2001:db8:0:0::9'));
  });

  it('falls back when there is no address', () => {
    expect(clientKey(undefined)).toBe('unknown');
    expect(clientKey('')).toBe('unknown');
  });
});
