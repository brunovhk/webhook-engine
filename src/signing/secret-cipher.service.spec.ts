import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { Env } from '../config/env';
import { SecretCipher } from './secret-cipher.service';

const createCipher = (): SecretCipher => {
  const key = randomBytes(32).toString('hex');
  return new SecretCipher(
    new ConfigService<Env, true>({ SECRET_ENCRYPTION_KEY: key }),
  );
};

describe('SecretCipher', () => {
  const cipher = createCipher();
  const plaintext = `whsec_${randomBytes(8).toString('hex')}`;

  it('round-trips without storing the plaintext', () => {
    const encrypted = cipher.encrypt(plaintext);

    expect(encrypted).not.toContain(plaintext);
    expect(cipher.decrypt(encrypted)).toBe(plaintext);
  });

  it('uses a fresh IV for every encryption', () => {
    expect(cipher.encrypt(plaintext)).not.toBe(cipher.encrypt(plaintext));
  });

  it('rejects tampered data, a wrong key and unknown formats', () => {
    const encrypted = cipher.encrypt(plaintext);
    const parts = encrypted.split(':');
    parts[3] = Buffer.from('tampered').toString('base64url');

    expect(() => cipher.decrypt(parts.join(':'))).toThrow();
    expect(() => createCipher().decrypt(encrypted)).toThrow();
    expect(() => cipher.decrypt(plaintext)).toThrow('Unsupported');
  });
});
