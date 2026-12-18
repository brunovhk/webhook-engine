import { validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  REDIS_HOST: 'localhost',
  CORS_ORIGINS: 'http://localhost:5173, https://app.example.com',
  DEMO_SESSION_SECRET: 'a'.repeat(32),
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
  ])('rejects %s=%j', (key, value) => {
    expect(() => validateEnv({ ...valid, [key]: value })).toThrow(key);
  });
});
