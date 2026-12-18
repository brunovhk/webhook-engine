import { validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  REDIS_HOST: 'localhost',
  CORS_ORIGINS: 'http://localhost:5173, https://app.example.com',
  DEMO_SESSION_SECRET: 'a'.repeat(32),
  SECRET_ENCRYPTION_KEY: 'ab'.repeat(32),
  SANDBOX_BASE_URL: 'http://localhost:3000',
};

describe('validateEnv', () => {
  it('applies defaults and parses the origin list', () => {
    expect(validateEnv(valid)).toMatchObject({
      PORT: 3000,
      REDIS_PORT: 6379,
      LIVE_DEMO_ENABLED: false,
      CORS_ORIGINS: ['http://localhost:5173', 'https://app.example.com'],
    });
  });

  it('parses LIVE_DEMO_ENABLED=true', () => {
    expect(
      validateEnv({ ...valid, LIVE_DEMO_ENABLED: 'true' }).LIVE_DEMO_ENABLED,
    ).toBe(true);
  });

  it.each([
    ['DATABASE_URL', 'mysql://localhost/db'],
    ['REDIS_HOST', ''],
    ['REDIS_PORT', '70000'],
    ['CORS_ORIGINS', '*'],
    ['CORS_ORIGINS', 'http://localhost:5173/path'],
    ['CORS_ORIGINS', ''],
    ['LIVE_DEMO_ENABLED', 'yes'],
    ['DEMO_SESSION_SECRET', 'short'],
    ['SECRET_ENCRYPTION_KEY', 'zz'.repeat(32)],
    ['SECRET_ENCRYPTION_KEY', 'ab'.repeat(16)],
    ['SANDBOX_BASE_URL', 'http://localhost:3000/path'],
    ['NODE_ENV', 'staging'],
    ['WORKER_CONCURRENCY', '41'],
  ])('rejects %s=%j', (key, value) => {
    expect(() => validateEnv({ ...valid, [key]: value })).toThrow(key);
  });
});
