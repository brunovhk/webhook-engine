import { createHash, randomBytes } from 'node:crypto';

export interface GeneratedApiKey {
  key: string;
  keyHash: string;
  keyPrefix: string;
}

// API keys carry 256 bits of entropy, so a fast hash is enough for lookup.
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export function generateApiKey(): GeneratedApiKey {
  const key = `whk_${randomBytes(32).toString('base64url')}`;
  return { key, keyHash: hashApiKey(key), keyPrefix: key.slice(0, 12) };
}
