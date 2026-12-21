import { generateApiKey, hashApiKey } from './api-key';

describe('API keys', () => {
  it('generates a prefixed key with a matching hash and prefix', () => {
    const { key, keyHash, keyPrefix } = generateApiKey();

    expect(key).toMatch(/^whk_[A-Za-z0-9_-]{43}$/);
    expect(keyPrefix).toBe(key.slice(0, 12));
    expect(keyHash).toBe(hashApiKey(key));
    expect(keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(keyHash).not.toContain(key);
  });

  it('never repeats a key', () => {
    const keys = new Set(
      Array.from({ length: 50 }, () => generateApiKey().key),
    );

    expect(keys.size).toBe(50);
  });

  it('hashes deterministically', () => {
    expect(hashApiKey('whk_a')).toBe(hashApiKey('whk_a'));
    expect(hashApiKey('whk_a')).not.toBe(hashApiKey('whk_b'));
  });
});
