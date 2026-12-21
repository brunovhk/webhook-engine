import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  DEMO_TENANT_ID,
  SESSION_TTL_SECONDS,
  SessionService,
} from './session.service';

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

describe('SessionService', () => {
  const store = new Map<string, string>();
  const setWithTtl = jest.fn<Promise<void>, [string, string, number]>();
  const upsert = jest.fn<Promise<void>, [unknown]>();
  const service = new SessionService(
    {
      setWithTtl,
      get: (key: string) => Promise.resolve(store.get(key) ?? null),
      delete: (key: string) => {
        store.delete(key);
        return Promise.resolve();
      },
    } as unknown as RedisService,
    { tenant: { upsert } } as unknown as PrismaService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    store.clear();
    setWithTtl.mockImplementation((key, value) => {
      store.set(key, value);
      return Promise.resolve();
    });
    upsert.mockResolvedValue();
  });

  it('opens a session for the demo tenant with a limited lifetime', async () => {
    const sessionId = await service.createDemoSession();

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: DEMO_TENANT_ID } }),
    );
    expect(setWithTtl).toHaveBeenCalledWith(
      expect.any(String),
      DEMO_TENANT_ID,
      SESSION_TTL_SECONDS,
    );
    await expect(service.findTenantId(sessionId)).resolves.toBe(DEMO_TENANT_ID);
  });

  it('stores only a hash of the session id', async () => {
    const sessionId = await service.createDemoSession();

    const [key] = setWithTtl.mock.calls[0] ?? [];
    expect(key).toMatch(/^session:[0-9a-f]{64}$/);
    expect(key).not.toContain(sessionId);
  });

  it('does not know an unissued session', async () => {
    await expect(service.findTenantId('unknown')).resolves.toBeNull();
  });

  it('revokes a session', async () => {
    const sessionId = await service.createDemoSession();

    await service.destroy(sessionId);

    await expect(service.findTenantId(sessionId)).resolves.toBeNull();
  });
});
