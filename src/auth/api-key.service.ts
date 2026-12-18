import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { generateApiKey, hashApiKey } from './api-key';

const LAST_USED_REFRESH_MS = 60_000;

export interface CreatedTenantKey {
  tenantId: string;
  apiKey: string;
}

@Injectable()
export class ApiKeyService {
  constructor(private readonly prisma: PrismaService) {}

  async authenticate(key: string): Promise<string | null> {
    const record = await this.prisma.apiKey.findUnique({
      where: { keyHash: hashApiKey(key) },
    });
    if (!record || record.revokedAt) {
      return null;
    }

    const lastUsed = record.lastUsedAt?.getTime() ?? 0;
    if (Date.now() - lastUsed > LAST_USED_REFRESH_MS) {
      await this.prisma.apiKey.update({
        where: { id: record.id },
        data: { lastUsedAt: new Date() },
      });
    }

    return record.tenantId;
  }

  async createTenantWithKey(name: string): Promise<CreatedTenantKey> {
    const { key, keyHash, keyPrefix } = generateApiKey();
    const tenant = await this.prisma.tenant.create({
      data: {
        name,
        apiKeys: { create: { name: 'default', keyHash, keyPrefix } },
      },
    });

    return { tenantId: tenant.id, apiKey: key };
  }
}
